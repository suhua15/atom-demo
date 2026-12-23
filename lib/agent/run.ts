import { prisma } from "@/lib/db";
import { loadTemplateFiles } from "@/lib/template";
import { AtomDriver } from "@/lib/agent/atom-driver";
import { readModelChannel } from "@/lib/agent/config";
import { GENERATION_SYSTEM_PROMPT, THINKING_TOO_LONG_HINT } from "@/lib/agent/prompt";
import { buildModelMessages } from "@/lib/agent/model-context";
import { runAgentLoop, type LoopMessage } from "@/lib/agent/loop/agentLoop";
import { UpstreamPartialError } from "@/lib/agent/driver/channelRequest";
import { createClientGeneratedId } from "@/lib/agent/constants";
import type { RunStep } from "@/lib/agent/steps";
import {
  appendEvents,
  buildNoticeEvent,
  buildSystemMessageEvent,
  buildTurnEndEvent,
  buildTurnStartEvent,
  buildUserMessageEvent,
} from "@/lib/agent/events";
import {
  clearController,
  clearLiveFiles,
  clearLiveSteps,
  getController,
  registerController,
  setLiveFiles,
  setLiveSteps,
  turnKey,
} from "@/lib/agent/live";

const RUN_TIMEOUT_MS = 180_000;

function describeError(error: unknown): string {
  if (error instanceof UpstreamPartialError) return error.upstreamError.userFacingMessage;
  if (error instanceof Error && error.message) return error.message;
  return "模型调用失败";
}

function parseFiles(filesJson: string): Record<string, string> | null {
  try {
    const parsed: unknown = JSON.parse(filesJson);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const entries = Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === "string");
    return Object.fromEntries(entries);
  } catch {
    return null;
  }
}

/** 项目内下一个轮次号（由事件日志推导，对齐博客由 turn/start 数轮号）。 */
export async function nextTurn(projectId: string): Promise<number> {
  const aggregate = await prisma.runEvent.aggregate({
    where: { projectId },
    _max: { turn: true },
  });
  return (aggregate._max.turn ?? 0) + 1;
}

/** 写入开轮事件（turn/start + system/message + user/message）并在后台启动生成；不阻塞 HTTP。 */
export async function startRun(params: { projectId: string; prompt: string; turn: number }): Promise<void> {
  const { projectId, prompt, turn } = params;
  const time = Date.now();
  await appendEvents(projectId, [
    buildTurnStartEvent({ turn, time }),
    buildSystemMessageEvent({ turn, step: 1, text: GENERATION_SYSTEM_PROMPT, time }),
    buildUserMessageEvent({
      turn,
      step: 1,
      messageId: createClientGeneratedId(),
      text: prompt,
      time,
    }),
  ]);

  const key = turnKey(projectId, turn);
  const controller = new AbortController();
  registerController(key, controller);
  void executeRun({ projectId, turn, prompt, controller })
    .catch(async (error) => {
      console.error("[run] fatal", projectId, turn, error);
      const now = Date.now();
      await appendEvents(projectId, [
        buildNoticeEvent({ turn, text: "内部错误，生成中止", time: now }),
        buildTurnEndEvent({ turn, reason: "error", errorCode: "run_error", time: now }),
      ]).catch(() => {});
    })
    .finally(() => {
      clearController(key);
      clearLiveSteps(key);
      clearLiveFiles(key);
    });
}

/** 中断一个进行中的轮次：找到运行时控制器则 abort；找不到（进程重启）由调用方按事件收口。 */
export function cancelRunningTurn(projectId: string, turn: number): boolean {
  const controller = getController(turnKey(projectId, turn));
  if (!controller) return false;
  controller.abort();
  return true;
}

async function executeRun(params: {
  projectId: string;
  turn: number;
  prompt: string;
  controller: AbortController;
}): Promise<void> {
  const { projectId, turn, prompt, controller } = params;
  const key = turnKey(projectId, turn);
  const combinedSignal = AbortSignal.any([controller.signal, AbortSignal.timeout(RUN_TIMEOUT_MS)]);
  const shouldStop = (): boolean => controller.signal.aborted;

  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) return;
  const parentVersion = project.currentVersionId
    ? await prisma.version.findUnique({ where: { id: project.currentVersionId } })
    : null;
  // 降级模板不是用户意图的产物：不作为后续生成的基线，避免模型把模板改造成别的应用
  const parentFiles = parentVersion && parentVersion.name !== "模板降级" ? parseFiles(parentVersion.filesJson) : null;


  let steps: RunStep[] = [];
  const persistSteps = (next: RunStep[]): void => {
    steps = next;
    setLiveSteps(key, next);
  };

  let files: Record<string, string> | null = null;
  let summary: string | null = null;
  let fallbackReason = "";
  let driver: AtomDriver | null = null;

  const MAX_THINKING_HINTS = 3;
  let thinkingHints = 0;
  let completedNudged = false;
  let attempt = 0;

  try {
    const channel = readModelChannel();
    const activeDriver = new AtomDriver({
      channel,
      onSteps: persistSteps,
      onFiles: (next) => setLiveFiles(key, next),
      projectId,
      turn,
      initialFiles: parentFiles,
    });
    driver = activeDriver;
    const messages: LoopMessage[] = await buildModelMessages({
      projectId,
      turn,
      prompt,
      parentFiles,
    });
    const loopLimits = { maxTotalSteps: 16, maxWallClockMs: RUN_TIMEOUT_MS, maxConsecutiveToolFailures: 3 };

    while (true) {
      attempt += 1;
      try {
        const outcome = await runAgentLoop({
          driver: activeDriver,
          turn: attempt,
          messages,
          signal: combinedSignal,
          tokenBudget: null,
          limits: loopLimits,
        });
        const result = activeDriver.getResult();
        if (result.files) {
          files = result.files;
          summary = result.summary;
          break;
        }
        if (shouldStop()) break;
        if (activeDriver.getLastFinishReason() === "length") {
          fallbackReason = "模型输出达到 max_tokens 上限被截断（思考内容占满了额度），未完成提交，请重试";
          break;
        }
        if (outcome.stopReason === "completed" && !completedNudged) {
          completedNudged = true;
          const nudge = "你还没有调用 finish。请继续用 write_file/edit_file 完成文件，然后调用 finish({ summary }) 提交（不能只回复文字）。";
          persistSteps([
            ...steps,
            {
              kind: "notice",
              title: "模型未提交文件",
              detail: "模型只回复了文字，正在要求其完成文件并调用 finish 提交…",
              status: "running",
            },
          ]);
          messages.push({ role: "user", content: nudge });
          await appendEvents(projectId, [
            buildUserMessageEvent({
              turn,
              step: 1,
              messageId: createClientGeneratedId(),
              text: nudge,
              time: Date.now(),
              plugin: { plugin: "atom-generation-guard", summary: "模型未提交文件，要求完成文件并调用 finish" },
            }),
          ]);
          continue;
        }
        if (outcome.stopMessage) {
          fallbackReason = outcome.stopMessage;
        } else {
          fallbackReason =
            outcome.stopReason === "completed"
              ? "模型只回复了文字，未调用 finish 提交文件"
              : `模型未提交有效结果（${outcome.stopReason}）`;
        }
        break;
      } catch (error) {
        if (shouldStop()) break;
        const isTimeout = error instanceof UpstreamPartialError && error.upstreamError.errorClass === "timeout";
        if (isTimeout && thinkingHints < MAX_THINKING_HINTS) {
          thinkingHints += 1;
          const hint = THINKING_TOO_LONG_HINT(thinkingHints, MAX_THINKING_HINTS);
          persistSteps([
            ...steps,
            {
              kind: "notice",
              title: `思考过长导致超时（第 ${thinkingHints}/${MAX_THINKING_HINTS} 次）`,
              detail: "已向模型追加「思考要点、不写代码」提示并重试…",
              status: "error",
            },
          ]);
          messages.push({ role: "user", content: hint });
          await appendEvents(projectId, [
            buildUserMessageEvent({
              turn,
              step: 1,
              messageId: createClientGeneratedId(),
              text: hint,
              time: Date.now(),
              plugin: {
                plugin: "atom-thinking-guard",
                summary: `思考过长，第 ${thinkingHints}/${MAX_THINKING_HINTS} 次提示精简思考`,
              },
            }),
          ]);
          continue;
        }
        fallbackReason = isTimeout
          ? `思考过长连续超时（已提示 ${MAX_THINKING_HINTS} 次仍未改善），已结束本轮生成`
          : describeError(error);
        break;
      }
    }
  } catch (error) {
    fallbackReason = describeError(error);
  }
  if (driver) {
    await driver.finalizeTurn();
  } else {
    await appendEvents(projectId, [
      buildTurnEndEvent({ turn, reason: "error", errorCode: "run_error", time: Date.now() }),
    ]);
  }

  if (shouldStop()) {
    await appendEvents(projectId, [
      buildNoticeEvent({ turn, text: "已取消本次生成，当前版本保持不变。", time: Date.now() }),
    ]);
    return;
  }

  const degraded = !files;
  const usedFiles = files ?? loadTemplateFiles();
  const latest = await prisma.version.findFirst({
    where: { projectId },
    orderBy: { seq: "desc" },
    select: { seq: true },
  });
  const seq = (latest?.seq ?? 0) + 1;
  const summaryText = (summary ?? "").trim();
  const versionName = degraded ? "模板降级" : summaryText.slice(0, 24) || `第 ${seq} 版`;

  await prisma.$transaction(async (tx) => {
    const version = await tx.version.create({
      data: {
        projectId,
        seq,
        parentVersionId: parentVersion?.id ?? null,
        name: versionName,
        prompt,
        filesJson: JSON.stringify(usedFiles),
        entry: parentVersion?.entry ?? "src/main.tsx",
        scaffoldVer: 1,
      },
    });
    await tx.project.update({
      where: { id: projectId },
      data: { currentVersionId: version.id },
    });
  });

  await appendEvents(projectId, [
    buildNoticeEvent({
      turn,
      text: degraded ? `已降级使用内置模板：${fallbackReason}` : `已保存新版本 v${seq} · ${versionName}`,
      time: Date.now(),
    }),
  ]);
}
