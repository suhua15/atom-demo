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
import { MAX_OUTPUT_TOKENS } from "@/lib/agent/config";
import type { RunStep } from "@/lib/agent/steps";

const MODEL_RETRY_ATTEMPTS = 2;
const MODEL_RETRY_DELAY_MS = 600;

function preview(text: string, max = 240): string {
  const compact = text.replace(/\s+/g, " ").trim();
  return compact.length > max ? `${compact.slice(0, max)}…` : compact;
}

/** atom-demo 的 AgentLoopDriver：调 DeepSeek、执行 finalize_site、把过程累积成展示步骤。 */
export class AtomDriver implements AgentLoopDriver {
  private readonly steps: RunStep[] = [];
  private readonly toolContext: ToolContext = { files: null, summary: null };
  private readonly fingerprints = new Map<string, number>();
  private readonly channel: AgentModelChannel;
  private readonly onSteps: (steps: RunStep[]) => void;
  stopReason: AgentLoopStopReason | "error" | null = null;
  stopMessage: string | null = null;

  constructor(options: { channel: AgentModelChannel; onSteps: (steps: RunStep[]) => void }) {
    this.channel = options.channel;
    this.onSteps = options.onSteps;
  }

  getResult(): { files: Record<string, string> | null; summary: string | null } {
    return { files: this.toolContext.files, summary: this.toolContext.summary };
  }

  getSteps(): RunStep[] {
    return [...this.steps];
  }

  private pushStep(step: RunStep): void {
    this.steps.push(step);
    this.onSteps([...this.steps]);
  }

  async callModel(params: {
    messages: LoopMessage[];
    signal: AbortSignal;
    toolsEnabled: boolean;
  }): Promise<LoopModelCallResult> {
    let attempt = 0;
    while (true) {
      attempt += 1;
      try {
        return await runChannelRequest({
          channel: this.channel,
          messages: params.messages,
          toolsEnabled: params.toolsEnabled,
          tools: AGENT_TOOL_DECLARATIONS,
          maxOutputTokens: MAX_OUTPUT_TOKENS,
          signal: params.signal,
          onDelta: () => {},
        });
      } catch (error) {
        const canRetry =
          error instanceof UpstreamPartialError &&
          error.upstreamError.retryable &&
          error.partial.contentBlocks.length === 0 &&
          attempt < MODEL_RETRY_ATTEMPTS &&
          !params.signal.aborted;
        if (!canRetry) throw error;
        const { promise, resolve } = Promise.withResolvers<void>();
        setTimeout(resolve, MODEL_RETRY_DELAY_MS);
        await promise;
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
    return executeToolCall({
      toolCall: params.toolCall,
      fingerprints: this.fingerprints,
      context: this.toolContext,
    });
  }

  recordAssistantMessage(params: { turn: number; step: number; message: LoopAssistantMessage }): void {
    const { step, message } = params;
    const toolNames = message.toolCalls.map((call) => call.name).join("、");
    const text = preview(message.content);
    const detail = [text, toolNames ? `请求工具：${toolNames}` : ""].filter(Boolean).join(" · ");
    this.pushStep({
      kind: "model",
      step,
      title: `第 ${step} 步：模型生成`,
      detail: detail || "（无文本输出）",
      status: "ok",
    });
  }

  recordInjectedUserMessage(): void {}

  recordToolResult(params: {
    turn: number;
    step: number;
    message: { name: string; content: string };
    isError: boolean;
    errorCode: string | null;
  }): void {
    const { step, message, isError, errorCode } = params;
    this.pushStep({
      kind: "tool",
      step,
      title: `调用 ${message.name}`,
      detail: preview(message.content) || (errorCode ?? ""),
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
    this.stopReason = params.reason;
    this.stopMessage = params.stopMessage;
    if (params.stopMessage) {
      this.pushStep({ kind: "notice", title: "已停止", detail: params.stopMessage, status: "error" });
    }
  }

  now(): number {
    return Date.now();
  }
}
