import type {
  AgentLoopDriver,
  LoopAssistantMessage,
  LoopMessage,
  LoopModelCallResult,
  LoopToolCall,
  LoopToolResult,
} from "@/lib/agent/loop/agentLoop";
import type { AgentLoopStopReason } from "@/lib/agent/loop/loopGuards";
import { runChannelRequest, UpstreamPartialError, type AgentModelChannel } from "@/lib/agent/driver/channelRequest";
import { AGENT_TOOL_DECLARATIONS, executeToolCall, type ToolContext } from "@/lib/agent/tools";
import { readMaxOutputTokens, readRequestWallClock, readThinkingOption } from "@/lib/agent/config";
import { createClientGeneratedId } from "@/lib/agent/constants";
import type { RunStep, RunToolCallView } from "@/lib/agent/steps";
import {
  appendEvents,
  buildAssistantCallFailedEvent,
  buildAssistantMessageEvent,
  buildLlmRetryEvent,
  buildLlmRetryStartedEvent,
  buildNoticeEvent,
  buildStepEndEvent,
  buildStepStartEvent,
  buildToolCallEvent,
  buildToolResultEvent,
  buildTurnEndEvent,
  type EventUsage,
  type RunEventInput,
  type TurnEndReason,
} from "@/lib/agent/events";

const MODEL_RETRY_ATTEMPTS = 2;
const MODEL_RETRY_DELAY_MS = 600;
const STREAM_FLUSH_INTERVAL_MS = 400;

function preview(text: string, max = 240): string {
  const compact = text.replace(/\s+/g, " ").trim();
  return compact.length > max ? `${compact.slice(0, max)}…` : compact;
}

function summarizeToolArguments(name: string, args: Record<string, unknown> | null): string {
  if (!args) return "";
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
      return preview(JSON.stringify(args), 200);
  }
}

function truncateToolDetail(text: string, max = 2000): string {
  return text.length > max ? `${text.slice(0, max)}…（已截断，共 ${text.length} 字符）` : text;
}

/* atom-demo 的 AgentLoopDriver：调 DeepSeek（流式增量）、执行工具集、写事件日志与展示步骤。 */
function toTurnEndReason(reason: AgentLoopStopReason | "error"): TurnEndReason {
  if (reason === "max_total_steps") return "max_steps";
  if (reason === "completed" || reason === "aborted" || reason === "error") return reason;
  return "error";
}
export class AtomDriver implements AgentLoopDriver {
  private readonly steps: RunStep[] = [];
  private readonly toolContext: ToolContext;
  private readonly fingerprints = new Map<string, number>();
  private readonly channel: AgentModelChannel;
  private readonly onSteps: (steps: RunStep[]) => void;
  private readonly onFiles: ((files: Record<string, string>) => void) | null;
  private readonly projectId: string;
  private readonly turn: number;
  private readonly provider = "deepseek";
  private eventQueue: Promise<void> = Promise.resolve();
  private endedTurn = false;
  private finalizedTurn = false;
  private pendingEnd: {
    reason: AgentLoopStopReason | "error";
    errorCode: string | null;
    stopMessage: string | null;
  } | null = null;
  private openStep: number | null = null;
  private currentOrdinal = 0;
  private lastReasoning = "";
  private readonly toolArgsById = new Map<string, string>();
  private liveStepIndex = -1;
  private liveOrdinal = 0;
  private modelCallCount = 0;
  private lastFinishReason: string | null = null;
  private lastErrorClass: string | null = null;
  private liveReasoning = "";
  private liveText = "";
  private lastNotifyAt = 0;
  stopReason: AgentLoopStopReason | "error" | null = null;
  stopMessage: string | null = null;

  constructor(options: {
    channel: AgentModelChannel;
    onSteps: (steps: RunStep[]) => void;
    onFiles?: (files: Record<string, string>) => void;
    projectId: string;
    turn: number;
    initialFiles?: Record<string, string> | null;
  }) {
    this.channel = options.channel;
    this.onSteps = options.onSteps;
    this.onFiles = options.onFiles ?? null;
    this.projectId = options.projectId;
    this.turn = options.turn;
    this.toolContext = { files: { ...(options.initialFiles ?? {}) }, summary: null, finished: false };
  }

  getResult(): { files: Record<string, string> | null; summary: string | null } {
    return {
      files: this.toolContext.finished ? this.toolContext.files : null,
      summary: this.toolContext.summary,
    };
  }

  getSteps(): RunStep[] {
    return [...this.steps];
  }

  getLastFinishReason(): string | null {
    return this.lastFinishReason;
  }

  hasEndedTurn(): boolean {
    return this.endedTurn;
  }

  hasFinalizedTurn(): boolean {
    return this.finalizedTurn;
  }

  /** 在 run 最终收尾时写 turn/end（只写一次）；循环每次 conclude 调 endTurn 只暂存停因。 */
  async finalizeTurn(): Promise<void> {
    if (this.finalizedTurn) return;
    this.finalizedTurn = true;
    const now = Date.now();
    const pending = this.pendingEnd ?? { reason: "error" as const, errorCode: "run_error", stopMessage: null };
    if (this.openStep !== null) {
      this.recordEvent(
        buildStepEndEvent({
          turn: this.turn,
          step: this.openStep,
          status: pending.reason === "aborted" ? "aborted" : pending.reason === "completed" ? "ok" : "error",
          errorCode: pending.reason === "completed" || pending.reason === "aborted" ? null : (pending.errorCode ?? pending.reason),
          time: now,
        }),
      );
      this.openStep = null;
    }
    const reason = toTurnEndReason(pending.reason);
    const errorCode =
      pending.reason === "completed" || pending.reason === "aborted"
        ? pending.errorCode
        : (pending.errorCode ?? this.lastErrorClass ?? (pending.reason === "error" ? "run_error" : pending.reason));
    this.recordEvent(
      buildTurnEndEvent({
        turn: this.turn,
        reason,
        errorCode,
        time: now,
      }),
    );
    await this.flushEvents();
  }

  private recordEvent(input: RunEventInput): void {
    this.eventQueue = this.eventQueue
      .then(() => appendEvents(this.projectId, [input]))
      .catch((error) => {
        console.error("[run] append event failed", error);
      });
  }

  private async flushEvents(): Promise<void> {
    await this.eventQueue;
  }

  private pushStep(step: RunStep): void {
    this.steps.push(step);
    this.notifySteps(true);
  }

  private notifySteps(force: boolean): void {
    const now = Date.now();
    if (!force && now - this.lastNotifyAt < STREAM_FLUSH_INTERVAL_MS) return;
    this.lastNotifyAt = now;
    this.onSteps([...this.steps]);
  }

  private updateLiveStep(): void {
    if (this.liveStepIndex < 0) return;
    this.steps[this.liveStepIndex] = {
      ...this.steps[this.liveStepIndex],
      reasoning: this.liveReasoning || undefined,
      detail: this.liveText || undefined,
      status: "running",
    };
    this.notifySteps(false);
  }

  async callModel(params: {
    messages: LoopMessage[];
    signal: AbortSignal;
    turn: number;
    step: number;
    toolsEnabled: boolean;
  }): Promise<LoopModelCallResult> {
    const ordinal = ++this.modelCallCount;
    this.liveOrdinal = ordinal;
    this.currentOrdinal = ordinal;
    const startTime = Date.now();
    if (this.openStep !== null) {
      this.recordEvent(
        buildStepEndEvent({
          turn: this.turn,
          step: this.openStep,
          status: "ok",
          errorCode: null,
          time: startTime,
        }),
      );
    }
    this.openStep = ordinal;
    this.recordEvent(buildStepStartEvent({ turn: this.turn, step: ordinal, time: startTime }));

    this.liveStepIndex = this.steps.length;
    this.steps.push({
      kind: "model",
      step: ordinal,
      title: `第 ${ordinal} 步：模型生成`,
      status: "running",
    });
    this.notifySteps(true);

    let attempt = 0;
    while (true) {
      attempt += 1;
      this.liveReasoning = "";
      this.liveText = "";
      if (attempt > 1) {
        this.recordEvent(
          buildLlmRetryStartedEvent({ turn: this.turn, step: ordinal, attempt, time: Date.now() }),
        );
      }
      try {
        const result = await runChannelRequest({
          channel: this.channel,
          messages: params.messages,
          toolsEnabled: params.toolsEnabled,
          tools: AGENT_TOOL_DECLARATIONS,
          maxOutputTokens: readMaxOutputTokens(),
          thinking: readThinkingOption(),
          wallClock: readRequestWallClock(),
          signal: params.signal,
          onDelta: (delta, channel) => {
            if (channel === "reasoning") this.liveReasoning += delta;
            else this.liveText += delta;
            this.updateLiveStep();
          },
        });
        this.lastFinishReason = result.finishReason;
        this.lastReasoning = result.contentBlocks
          .filter((block) => block.type === "reasoning")
          .map((block) => block.text)
          .join("\n")
          .trim();
        const usage: EventUsage = {
          inputTokens: result.inputTokens,
          outputTokens: result.outputTokens,
          totalTokens: result.inputTokens + result.outputTokens,
          cacheReadTokens: result.cachedTokens,
          ...(result.reasoningTokens > 0 ? { reasoningTokens: result.reasoningTokens } : {}),
          ...(result.hasAuthoritativeUsage ? {} : { estimated: true as const }),
        };
        this.recordEvent(
          buildAssistantMessageEvent({
            turn: this.turn,
            step: ordinal,
            messageId: createClientGeneratedId(),
            contentBlocks: result.contentBlocks,
            toolCalls: result.toolCalls.map((call) => ({
              id: call.id,
              name: call.name,
              rawArguments: call.rawArguments,
            })),
            provider: this.provider,
            model: this.channel.model,
            usage,
            interrupted: result.aborted ? true : undefined,
            time: Date.now(),
          }),
        );
        return result;
      } catch (error) {
        const errorClass = error instanceof UpstreamPartialError ? error.upstreamError.errorClass : "error";
        this.lastErrorClass = errorClass;
        const canRetry =
          error instanceof UpstreamPartialError &&
          error.upstreamError.retryable &&
          error.partial.contentBlocks.length === 0 &&
          attempt < MODEL_RETRY_ATTEMPTS &&
          !params.signal.aborted;
        if (canRetry) {
          this.recordEvent(
            buildAssistantCallFailedEvent({
              turn: this.turn,
              step: ordinal,
              reason: errorClass,
              retried: true,
              time: Date.now(),
            }),
          );
          this.recordEvent(
            buildLlmRetryEvent({
              turn: this.turn,
              step: ordinal,
              attempt: attempt + 1,
              reason: `retry_same_model:${errorClass}`,
              time: Date.now(),
            }),
          );
          const { promise, resolve } = Promise.withResolvers<void>();
          setTimeout(resolve, MODEL_RETRY_DELAY_MS);
          await promise;
          continue;
        }
        const partial = error instanceof UpstreamPartialError ? error.partial : null;
        const partialBlocks = (partial?.contentBlocks ?? []).map((block) => ({
          type: block.type,
          text: block.text,
          ...(block.startedAt ? { startedAt: block.startedAt } : {}),
          ...(block.finishedAt ? { finishedAt: block.finishedAt } : {}),
        }));
        const fallbackBlocks = [
          ...(this.liveReasoning.trim() ? [{ type: "reasoning" as const, text: this.liveReasoning.trim() }] : []),
          ...(this.liveText.trim() ? [{ type: "text" as const, text: this.liveText.trim() }] : []),
        ];
        const archivedBlocks = partialBlocks.length > 0 ? partialBlocks : fallbackBlocks;
        // 超时 / 断流前已产出的思考与正文照常归档（对齐博客的 partial 处理：不丢弃、不重试）
        if (archivedBlocks.length > 0) {
          this.recordEvent(
            buildAssistantMessageEvent({
              turn: this.turn,
              step: ordinal,
              messageId: createClientGeneratedId(),
              contentBlocks: archivedBlocks,
              toolCalls: [],
              provider: this.provider,
              model: this.channel.model,
              ...(partial
                ? {
                    usage: {
                      inputTokens: partial.inputTokens,
                      outputTokens: partial.outputTokens,
                      totalTokens: partial.inputTokens + partial.outputTokens,
                      cacheReadTokens: partial.cachedTokens,
                      ...(partial.reasoningTokens > 0 ? { reasoningTokens: partial.reasoningTokens } : {}),
                      ...(partial.hasAuthoritativeUsage ? {} : { estimated: true as const }),
                    },
                  }
                : {}),
              interrupted: true,
              errorCode: params.signal.aborted ? "user_cancelled" : errorClass,
              time: Date.now(),
            }),
          );
        }
        this.recordEvent(
          buildAssistantCallFailedEvent({
            turn: this.turn,
            step: ordinal,
            reason: params.signal.aborted ? "user_cancelled" : errorClass,
            time: Date.now(),
          }),
        );
        this.openStep = null;
        this.recordEvent(
          buildStepEndEvent({
            turn: this.turn,
            step: ordinal,
            status: params.signal.aborted ? "aborted" : "error",
            errorCode: params.signal.aborted ? null : errorClass,
            time: Date.now(),
          }),
        );
        if (this.liveStepIndex >= 0) {
          const message = error instanceof UpstreamPartialError ? error.upstreamError.userFacingMessage : "模型调用失败";
          const archivedReasoning = archivedBlocks
            .filter((block) => block.type === "reasoning")
            .map((block) => block.text)
            .join("\n")
            .trim();
          const archivedText = archivedBlocks
            .filter((block) => block.type === "text")
            .map((block) => block.text)
            .join("")
            .trim();
          this.steps[this.liveStepIndex] = {
            ...this.steps[this.liveStepIndex],
            detail: archivedText || this.liveText || message,
            reasoning: archivedReasoning || this.liveReasoning || undefined,
            status: "error",
          };
          this.notifySteps(true);
        }
        this.liveStepIndex = -1;
        throw error;
      }
    }
  }

  async prepareStep(): Promise<void> {}

  async executeTool(params: {
    toolCall: LoopToolCall;
    signal: AbortSignal;
    turn: number;
    step: number;
  }): Promise<LoopToolResult> {
    this.toolArgsById.set(params.toolCall.id, summarizeToolArguments(params.toolCall.name, params.toolCall.arguments));
    this.recordEvent(
      buildToolCallEvent({
        turn: this.turn,
        step: this.currentOrdinal,
        callId: params.toolCall.id,
        name: params.toolCall.name,
        arguments: params.toolCall.rawArguments,
        time: Date.now(),
      }),
    );
    const result = await executeToolCall({
      toolCall: params.toolCall,
      fingerprints: this.fingerprints,
      context: this.toolContext,
    });
    const mutating =
      params.toolCall.name === "write_file" ||
      params.toolCall.name === "edit_file" ||
      params.toolCall.name === "delete_file";
    if (result.status === "ok" && mutating && this.onFiles) {
      this.onFiles({ ...this.toolContext.files });
    }
    return result;
  }

  recordAssistantMessage(params: { turn: number; step: number; message: LoopAssistantMessage }): void {
    const { step, message } = params;
    const toolCalls: RunToolCallView[] = message.toolCalls.map((call) => ({
      name: call.name,
      argsSummary: summarizeToolArguments(call.name, call.arguments),
    }));
    const reasoning = this.lastReasoning || this.liveReasoning.trim() || undefined;
    this.lastReasoning = "";
    const ordinal = this.liveOrdinal || step;
    const truncated = this.lastFinishReason === "length";
    const finalText = message.content.trim() || this.liveText.trim();
    const finalStep: RunStep = {
      kind: "model",
      step: ordinal,
      title: `第 ${ordinal} 步：模型生成`,
      detail: finalText || (truncated ? "模型输出达到上限被截断，未产生正文或工具调用。" : undefined),
      reasoning,
      toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
      status: truncated && toolCalls.length === 0 ? "error" : "ok",
    };
    if (this.liveStepIndex >= 0 && this.liveStepIndex < this.steps.length) {
      this.steps[this.liveStepIndex] = finalStep;
    } else {
      this.steps.push(finalStep);
    }
    this.liveStepIndex = -1;
    this.liveReasoning = "";
    this.liveText = "";
    this.notifySteps(true);
  }

  recordInjectedUserMessage(): void {}

  recordToolResult(params: {
    turn: number;
    step: number;
    message: { toolCallId: string; name: string; content: string };
    footnote: string | null;
    isError: boolean;
    errorCode: string | null;
  }): void {
    const { message, isError, errorCode } = params;
    this.recordEvent(
      buildToolResultEvent({
        turn: this.turn,
        step: this.currentOrdinal,
        messageId: createClientGeneratedId(),
        toolCallId: message.toolCallId,
        content: message.content,
        footnote: params.footnote,
        isError,
        error: isError ? { name: message.name, code: errorCode ?? "error" } : null,
        time: Date.now(),
      }),
    );
    this.pushStep({
      kind: "tool",
      step: this.currentOrdinal,
      title: `调用 ${message.name}`,
      detail: truncateToolDetail(message.content || errorCode || ""),
      argsSummary: this.toolArgsById.get(message.toolCallId) || undefined,
      status: isError ? "error" : "ok",
    });
  }

  recordSkippedToolCalls(): void {}

  async endTurn(params: {
    turn: number;
    reason: AgentLoopStopReason | "error";
    errorCode: string | null;
    stopMessage: string | null;
  }): Promise<void> {
    this.endedTurn = true;
    this.stopReason = params.reason;
    this.stopMessage = params.stopMessage;
    this.pendingEnd = {
      reason: params.reason,
      errorCode: params.errorCode,
      stopMessage: params.stopMessage,
    };
    const now = Date.now();
    if (this.openStep !== null) {
      this.recordEvent(
        buildStepEndEvent({
          turn: this.turn,
          step: this.openStep,
          status: params.reason === "aborted" ? "aborted" : params.reason === "completed" ? "ok" : "error",
          errorCode: params.reason === "aborted" ? null : params.reason === "completed" ? null : params.reason,
          time: now,
        }),
      );
      this.openStep = null;
    }
    if (params.stopMessage) {
      this.recordEvent(
        buildNoticeEvent({ turn: this.turn, text: params.stopMessage, time: now }),
      );
      this.pushStep({ kind: "notice", title: "已停止", detail: params.stopMessage, status: "error" });
    }
    await this.flushEvents();
  }

  now(): number {
    return Date.now();
  }
}
