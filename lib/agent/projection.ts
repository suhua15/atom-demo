import type { RunStep } from "@/lib/agent/steps";
export interface ProjectedEventRow {
  type: string;
  turn: number | null;
  time: string;
  data: unknown;
}

export interface ProjectedBubble {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  turn: number;
}

interface EventMessageLike {
  id?: unknown;
  content?: unknown;
  source?: unknown;
}

function readMessage(data: Record<string, unknown>): EventMessageLike | null {
  if (!("message" in data)) return null;
  const message = data.message;
  if (!message || typeof message !== "object") return null;
  return message as EventMessageLike;
}

function messageText(message: EventMessageLike): string {
  if (!Array.isArray(message.content)) return "";
  return message.content
    .map((block) => {
      if (!block || typeof block !== "object") return "";
      if ("type" in block && block.type === "text" && "text" in block && typeof block.text === "string") {
        return block.text;
      }
      return "";
    })
    .join("")
    .trim();
}

/** 从 run_events 投影对话气泡：每轮 user/message（真人）+ 最终 assistant 文本（或降级/取消/手动编辑通知）。 */
export function projectBubbles(events: readonly ProjectedEventRow[]): ProjectedBubble[] {
  interface TurnState {
    user: ProjectedBubble | null;
    assistant: ProjectedBubble | null;
    notice: string | null;
    lastTime: string;
  }
  const turns = new Map<number, TurnState>();

  for (const event of events) {
    if (event.turn === null) continue;
    let state = turns.get(event.turn);
    if (!state) {
      state = { user: null, assistant: null, notice: null, lastTime: event.time };
      turns.set(event.turn, state);
    }
    state.lastTime = event.time;
    if (!event.data || typeof event.data !== "object") continue;
    const data = event.data as Record<string, unknown>;

    if (event.type === "user/message") {
      const message = readMessage(data);
      if (!message) continue;
      const source = message.source;
      if (!source || typeof source !== "object" || !("kind" in source) || source.kind !== "user") continue;
      state.user = {
        id: typeof message.id === "string" ? message.id : `${event.turn}-user`,
        role: "user",
        content: messageText(message),
        createdAt: event.time,
        turn: event.turn,
      };
    } else if (event.type === "assistant/message") {
      const message = readMessage(data);
      if (!message) continue;
      const text = messageText(message);
      if (text) {
        state.assistant = {
          id: typeof message.id === "string" ? message.id : `${event.turn}-assistant`,
          role: "assistant",
          content: text,
          createdAt: event.time,
          turn: event.turn,
        };
      }
    } else if (event.type === "app/notice" && typeof data.text === "string") {
      state.notice = data.text;
    }
  }

  const bubbles: ProjectedBubble[] = [];
  for (const turn of [...turns.keys()].sort((a, b) => a - b)) {
    const state = turns.get(turn);
    if (!state) continue;
    if (state.user) bubbles.push(state.user);
    const noticeIsTerminal =
      state.notice !== null &&
      (state.notice.startsWith("已降级使用内置模板") ||
        state.notice.startsWith("已取消本次生成") ||
        state.notice.startsWith("已保存手动编辑版本"));
    const assistantContent = noticeIsTerminal
      ? state.notice
      : state.assistant?.content ?? state.notice ?? null;
    if (assistantContent) {
      bubbles.push({
        id: state.assistant?.id ?? `notice-${turn}`,
        role: "assistant",
        content: assistantContent,
        createdAt: state.assistant?.createdAt ?? state.lastTime,
        turn,
      });
    }
  }
  return bubbles;
}

export type TurnStatus = "running" | "succeeded" | "failed" | "cancelled";

export interface TurnOutcome {
  status: TurnStatus;
  error: string | null;
}

function summarizeRawToolArguments(name: unknown, raw: unknown): string {
  if (typeof name !== "string" || typeof raw !== "string" || raw.length === 0) return "";
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return "";
  }
  if (!parsed || typeof parsed !== "object") return "";
  const args = parsed as Record<string, unknown>;
  const pathText = typeof args.path === "string" ? args.path : "";
  switch (name) {
    case "list_files":
      return "查看文件列表";
    case "read_file":
      return pathText;
    case "write_file":
      return pathText + (typeof args.content === "string" ? ` · ${args.content.length} 字符` : "");
    case "edit_file":
      return pathText + (typeof args.old_string === "string" && typeof args.new_string === "string" ? ` · 替换 ${args.old_string.length}→${args.new_string.length} 字符` : "");
    case "delete_file":
      return pathText;
    case "finish":
      return typeof args.summary === "string" ? args.summary : "提交完成";
    default:
      return JSON.stringify(args).slice(0, 200);
  }
}

function truncateToolDetail(text: string, max = 2000): string {
  return text.length > max ? `${text.slice(0, max)}…（已截断，共 ${text.length} 字符）` : text;
}

/** 任务状态由 run_events 推导（对齐博客）：有 turn/end 即结束，否则 running；降级/取消看 app/notice。 */
export function deriveTurnOutcome(events: readonly ProjectedEventRow[], turn: number): TurnOutcome {
  const turnEvents = events.filter((event) => event.turn === turn);
  let endReason: string | null = null;
  let endCode: string | null = null;
  let degradeNotice: string | null = null;
  let cancelNotice = false;
  let errorNotice: string | null = null;
  for (const event of turnEvents) {
    if (!event.data || typeof event.data !== "object") continue;
    const data = event.data as Record<string, unknown>;
    if (event.type === "turn/end" && typeof data.reason === "string") {
      endReason = data.reason;
      endCode = typeof data.errorCode === "string" ? data.errorCode : null;
    }
    if (event.type === "app/notice" && typeof data.text === "string") {
      if (data.text.startsWith("已降级使用内置模板")) degradeNotice = data.text;
      if (data.text.startsWith("已取消本次生成")) cancelNotice = true;
      if (data.text.startsWith("内部错误")) errorNotice = data.text;
    }
  }
  if (endReason === null) {
    return { status: "running", error: null };
  }
  if (endReason === "aborted" || cancelNotice) {
    return { status: "cancelled", error: null };
  }
  if (degradeNotice) {
    return { status: "failed", error: degradeNotice.replace(/^已降级使用内置模板：?/, "") || degradeNotice };
  }
  if (endReason === "error" || endReason === "max_steps") {
    return { status: "failed", error: errorNotice ?? endCode ?? endReason };
  }
  if (endCode) {
    return { status: "failed", error: endCode };
  }
  return { status: "succeeded", error: null };
}

/** 从 run_events 投影一轮的步骤时间线（模型调用 / 思考 / 正文 / 工具调用与结果 / 通知）。 */
export function projectTurnSteps(events: readonly ProjectedEventRow[], turn: number): RunStep[] {
  const steps: RunStep[] = [];
  const modelStepIndex = new Map<number, number>();
  const calls = new Map<string, { name: string; argsSummary: string }>();
  let lastAssistantText = "";
  let finalReplyStepIndex = -1;

  for (const event of events) {
    if (event.turn !== turn) continue;
    if (!event.data || typeof event.data !== "object") continue;
    const data = event.data as Record<string, unknown>;

    if (event.type === "step/start") {
      const stepNo = typeof data.step === "number" ? data.step : 0;
      modelStepIndex.set(stepNo, steps.length);
      steps.push({ kind: "model", step: stepNo, title: `第 ${stepNo} 步：模型生成`, status: "running" });
    } else if (event.type === "assistant/message") {
      const message = readMessage(data);
      if (!message || !Array.isArray(message.content)) continue;
      const reasoningParts: string[] = [];
      const textParts: string[] = [];
      const toolCalls: Array<{ name: string; argsSummary: string }> = [];
      for (const block of message.content) {
        if (!block || typeof block !== "object") continue;
        if (!("type" in block)) continue;
        if (block.type === "reasoning" && "text" in block && typeof block.text === "string") reasoningParts.push(block.text);
        if (block.type === "text" && "text" in block && typeof block.text === "string") textParts.push(block.text);
        if (block.type === "tool-call" && "name" in block && typeof block.name === "string") {
          toolCalls.push({
            name: block.name,
            argsSummary: summarizeRawToolArguments(block.name, "arguments" in block ? block.arguments : undefined),
          });
        }
      }
      const stepNo = typeof data.step === "number" ? data.step : 0;
      let index = modelStepIndex.get(stepNo);
      if (index === undefined) {
        index = steps.length;
        modelStepIndex.set(stepNo, index);
        steps.push({ kind: "model", step: stepNo, title: `第 ${stepNo} 步：模型生成`, status: "ok" });
      }
      const reasoning = reasoningParts.join("\n").trim();
      const text = textParts.join("").trim();
      const current = steps[index];
      steps[index] = {
        ...current,
        reasoning: reasoning || current.reasoning,
        detail: text || current.detail,
        toolCalls: toolCalls.length > 0 ? toolCalls : current.toolCalls,
      };
      if (text) {
        lastAssistantText = text;
        // 纯最终回复（无工具调用的最后一步）由对话气泡展示，避免步骤卡里重复一遍
        finalReplyStepIndex = toolCalls.length === 0 ? index : -1;
      }
    } else if (event.type === "tool/call") {
      if (typeof data.callId === "string" && typeof data.name === "string") {
        calls.set(data.callId, { name: data.name, argsSummary: summarizeRawToolArguments(data.name, data.arguments) });
      }
    } else if (event.type === "tool/result") {
      const message = readMessage(data);
      const stepNo = typeof data.step === "number" ? data.step : 0;
      if (!message || !Array.isArray(message.content)) continue;
      const block = message.content.find(
        (item): item is Record<string, unknown> =>
          !!item && typeof item === "object" && "type" in item && item.type === "tool-result",
      );
      if (!block) continue;
      const toolCallId = typeof block.toolCallId === "string" ? block.toolCallId : "";
      const call = calls.get(toolCallId);
      const inner = Array.isArray(block.content) ? block.content : [];
      const contentText = inner
        .map((item: unknown) => (item && typeof item === "object" && "text" in item && typeof item.text === "string" ? item.text : ""))
        .join("");
      const isError = block.isError === true;
      steps.push({
        kind: "tool",
        step: stepNo,
        title: `调用 ${call?.name ?? "工具"}`,
        detail: truncateToolDetail(contentText),
        argsSummary: call?.argsSummary || undefined,
        status: isError ? "error" : "ok",
      });
    } else if (event.type === "step/end") {
      const stepNo = typeof data.step === "number" ? data.step : 0;
      const index = modelStepIndex.get(stepNo);
      if (index !== undefined) {
        const status = typeof data.status === "string" ? data.status : "ok";
        const errorCode = typeof data.errorCode === "string" ? data.errorCode : null;
        steps[index] = {
          ...steps[index],
          status: status === "ok" ? "ok" : "error",
          detail: steps[index].detail ?? (errorCode ?? undefined),
        };
      }
    } else if (event.type === "assistant/call-failed") {
      const stepNo = typeof data.step === "number" ? data.step : 0;
      const index = modelStepIndex.get(stepNo);
      if (index !== undefined) {
        steps[index] = { ...steps[index], status: "error", detail: steps[index].detail ?? (typeof data.reason === "string" ? data.reason : undefined) };
      }
    } else if (event.type === "app/notice" && typeof data.text === "string") {
      const text = data.text;
      // 这些通知会作为该轮底部的终态气泡展示，步骤卡里不再重复
      const shownAsTerminalBubble =
        text.startsWith("已取消本次生成") ||
        text.startsWith("已降级使用内置模板") ||
        text.startsWith("已保存手动编辑版本");
      if (shownAsTerminalBubble) continue;
      const isError = text.startsWith("内部错误");
      steps.push({ kind: "notice", title: text, status: isError ? "error" : "ok" });
    }
  }
  if (
    finalReplyStepIndex >= 0 &&
    finalReplyStepIndex < steps.length &&
    lastAssistantText &&
    steps[finalReplyStepIndex].detail === lastAssistantText
  ) {
    if (steps[finalReplyStepIndex].reasoning) {
      steps[finalReplyStepIndex] = { ...steps[finalReplyStepIndex], detail: undefined };
    } else {
      steps.splice(finalReplyStepIndex, 1);
    }
  }

  const turnEnded =
    events.some(
      (event) =>
        event.turn === turn &&
        (event.type === "turn/end" ||
          (event.type === "app/notice" &&
            !!event.data &&
            typeof event.data === "object" &&
            "text" in event.data &&
            typeof event.data.text === "string" &&
            (event.data.text.startsWith("已取消本次生成") || event.data.text.startsWith("已降级使用内置模板")))),
    );
  if (turnEnded) {
    for (let index = 0; index < steps.length; index += 1) {
      if (steps[index].status === "running") steps[index] = { ...steps[index], status: "error" };
    }
  }
  return steps;
}
