import { prisma } from "@/lib/db";
import { loadTemplateFiles } from "@/lib/template";
import { AtomDriver } from "@/lib/agent/atom-driver";
import { readModelChannel } from "@/lib/agent/config";
import { GENERATION_SYSTEM_PROMPT } from "@/lib/agent/prompt";
import { runAgentLoop, type LoopMessage } from "@/lib/agent/loop/agentLoop";
import { UpstreamPartialError } from "@/lib/agent/driver/channelRequest";
import type { RunStep } from "@/lib/agent/steps";

const RUN_TIMEOUT_MS = 150_000;

function describeError(error: unknown): string {
  if (error instanceof UpstreamPartialError) return error.upstreamError.userFacingMessage;
  if (error instanceof Error && error.message) return error.message;
  return "模型调用失败";
}

function buildUserMessage(prompt: string, parentFiles: Record<string, string> | null): string {
  if (!parentFiles) return `用户需求：\n${prompt}`;
  return `当前版本文件（完整基线，请在此基础上修改）：\n${JSON.stringify(parentFiles)}\n\n用户需求：\n${prompt}`;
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

/** 后台启动一次生成 run（不阻塞 HTTP 响应）。 */
export function scheduleRun(runId: string): void {
  void executeRun(runId).catch(async (error) => {
    console.error("[run] fatal", runId, error);
    await prisma.run
      .update({ where: { id: runId }, data: { status: "failed", error: "内部错误，生成中止" } })
      .catch(() => {});
  });
}

async function executeRun(runId: string): Promise<void> {
  const run = await prisma.run.findUnique({ where: { id: runId }, include: { project: true } });
  if (!run || run.status !== "running") return;

  const parentVersion = run.project.currentVersionId
    ? await prisma.version.findUnique({ where: { id: run.project.currentVersionId } })
    : null;
  const parentFiles = parentVersion ? parseFiles(parentVersion.filesJson) : null;

  let steps: RunStep[] = [];
  let persistChain: Promise<void> = Promise.resolve();
  const persistSteps = (next: RunStep[]): void => {
    steps = next;
    persistChain = persistChain
      .then(() => prisma.run.update({ where: { id: runId }, data: { stepsJson: JSON.stringify(next) } }))
      .then(() => undefined)
      .catch(() => {});
  };

  let files: Record<string, string> | null = null;
  let summary: string | null = null;
  let fallbackReason = "";

  try {
    const channel = readModelChannel();
    const driver = new AtomDriver({ channel, onSteps: persistSteps });
    const messages: LoopMessage[] = [
      { role: "system", content: GENERATION_SYSTEM_PROMPT },
      { role: "user", content: buildUserMessage(run.prompt, parentFiles) },
    ];
    const loopLimits = { maxTotalSteps: 6, maxWallClockMs: RUN_TIMEOUT_MS, maxConsecutiveToolFailures: 3 };
    let outcome = await runAgentLoop({
      driver,
      turn: 1,
      messages,
      signal: AbortSignal.timeout(RUN_TIMEOUT_MS),
      tokenBudget: null,
      limits: loopLimits,
    });
    let result = driver.getResult();
    if (!result.files && outcome.stopReason === "completed") {
      persistSteps([
        ...steps,
        {
          kind: "notice",
          title: "模型未提交文件",
          detail: "模型只回复了文字，正在要求其调用 finalize_site 重新提交…",
          status: "running",
        },
      ]);
      messages.push({
        role: "user",
        content: "你还没有调用 finalize_site。必须调用 finalize_site 工具提交完整的 files 映射（不能只回复文字）。",
      });
      outcome = await runAgentLoop({
        driver,
        turn: 2,
        messages,
        signal: AbortSignal.timeout(RUN_TIMEOUT_MS),
        tokenBudget: null,
        limits: loopLimits,
      });
      result = driver.getResult();
    }
    if (result.files) {
      files = result.files;
      summary = result.summary;
    } else if (outcome.stopMessage) {
      fallbackReason = outcome.stopMessage;
    } else {
      fallbackReason =
        outcome.stopReason === "completed" ? "模型只回复了文字，未提交文件" : `模型未提交有效结果（${outcome.stopReason}）`;
    }
  } catch (error) {
    fallbackReason = describeError(error);
  }

  await persistChain;

  const degraded = !files;
  const usedFiles = files ?? loadTemplateFiles();
  const latest = await prisma.version.findFirst({
    where: { projectId: run.projectId },
    orderBy: { seq: "desc" },
    select: { seq: true },
  });
  const seq = (latest?.seq ?? 0) + 1;
  const summaryText = (summary ?? "").trim();
  const versionName = degraded ? "模板降级" : summaryText.slice(0, 24) || `第 ${seq} 版`;
  const assistantContent = degraded
    ? `模型生成失败：${fallbackReason}。已降级使用内置模板，可在左侧输入框重试。`
    : summaryText || "已生成新的版本。";

  steps.push({
    kind: "notice",
    title: degraded ? "已降级为内置模板" : "已保存新版本",
    detail: degraded ? fallbackReason : `v${seq} · ${versionName}`,
    status: degraded ? "error" : "ok",
  });
  persistSteps(steps);
  await persistChain;

  await prisma.$transaction(async (tx) => {
    const version = await tx.version.create({
      data: {
        projectId: run.projectId,
        seq,
        parentVersionId: parentVersion?.id ?? null,
        name: versionName,
        prompt: run.prompt,
        filesJson: JSON.stringify(usedFiles),
        entry: parentVersion?.entry ?? "src/main.tsx",
        scaffoldVer: 1,
      },
    });
    await tx.project.update({
      where: { id: run.projectId },
      data: { currentVersionId: version.id },
    });
    await tx.message.create({
      data: { projectId: run.projectId, role: "assistant", content: assistantContent },
    });
    await tx.run.update({
      where: { id: runId },
      data: {
        status: degraded ? "failed" : "succeeded",
        error: degraded ? fallbackReason : null,
        versionId: version.id,
      },
    });
  });
}
