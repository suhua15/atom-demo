import { prisma } from "@/lib/db";
import { createClientGeneratedId } from "@/lib/agent/constants";

export const SURFACE_EVENT_TYPES = ["system/message", "user/message", "assistant/message", "tool/result"] as const;
export type SurfaceEventType = (typeof SURFACE_EVENT_TYPES)[number];

export const LOG_EVENT_TYPES = [
  "turn/start",
  "turn/end",
  "step/start",
  "step/end",
  "tool/call",
  "assistant/call-failed",
  "llm/retry",
  "llm/retry-started",
] as const;
export type LogEventType = (typeof LOG_EVENT_TYPES)[number];

export const APP_EVENT_TYPES = ["app/notice"] as const;
export type AppEventType = (typeof APP_EVENT_TYPES)[number];

export type RunEventType = SurfaceEventType | LogEventType | AppEventType;

export type EventContentBlock =
  | { type: "text"; text: string }
  | { type: "reasoning"; text: string; startedAt?: string; finishedAt?: string }
  | { type: "tool-call"; id: string; name: string; arguments: string }
  | {
      type: "tool-result";
      toolCallId: string;
      content: Array<{ type: "text"; text: string }>;
      footnote?: string;
      isError?: boolean;
    };

export type EventMessageSource =
  | { kind: "user" }
  | { kind: "plugin"; plugin: string; form?: string; summary?: string }
  | { kind: "model"; provider: string; model: string }
  | { kind: "tool"; callId: string };

export interface EventMessage {
  id: string;
  role: "system" | "user" | "assistant";
  content: EventContentBlock[];
  source: EventMessageSource;
}

export interface EventUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  cacheReadTokens: number;
  reasoningTokens?: number;
  estimated?: true;
}

export type TurnEndReason = "completed" | "max_steps" | "aborted" | "error";

/** 各 type 的 data 形状（对齐博客 SessionEventDataMap 的 atom 子集） */
export interface RunEventDataMap {
  "system/message": { turn: number; step: number; message: EventMessage };
  "user/message": { turn: number; step: number; message: EventMessage };
  "assistant/message": {
    turn: number;
    step: number;
    message: EventMessage;
    usage?: EventUsage;
    interrupted?: true;
    errorCode?: string;
  };
  "tool/result": {
    turn: number;
    step: number;
    message: EventMessage;
    error?: { name: string; code: string; reason?: string };
  };
  "turn/start": { turn: number };
  "turn/end": { turn: number; reason: TurnEndReason; errorCode?: string };
  "step/start": { turn: number; step: number };
  "step/end": { turn: number; step: number; status: "ok" | "error" | "aborted"; errorCode: string | null };
  "tool/call": { turn: number; step: number; callId: string; name: string; arguments: string };
  "assistant/call-failed": { turn: number; step: number; reason: string; retried?: true };
  "llm/retry": { turn: number; step: number; attempt: number; reason: string };
  "llm/retry-started": { turn: number; step: number; attempt: number };
  "app/notice": { turn?: number; text: string };
}

export interface RunEventInput<T extends RunEventType = RunEventType> {
  id: string;
  type: T;
  time: number;
  data: RunEventDataMap[T];
  surfaceOp?: { op: "append" };
  ignorable?: boolean;
}

function isSurface(type: RunEventType): boolean {
  return (SURFACE_EVENT_TYPES as readonly string[]).includes(type);
}

const projectQueues = new Map<string, Promise<unknown>>();

/** 只追加写事件：按项目串行分配连号 seq，并与 data 同事务落 turn/step 派生列（对齐博客 AskSessionEvent）。 */
export function appendEvents(
  projectId: string,
  inputs: readonly RunEventInput[],
): Promise<void> {
  const task = async (): Promise<void> => {
    await prisma.$transaction(async (tx) => {
      const latest = await tx.runEvent.findFirst({
        where: { projectId },
        orderBy: { seq: "desc" },
        select: { seq: true },
      });
      let seq = latest?.seq ?? 0;
      for (const input of inputs) {
        seq += 1;
        const dataRecord = input.data as unknown as Record<string, unknown>;
        const turn = typeof dataRecord.turn === "number" ? dataRecord.turn : null;
        const step = typeof dataRecord.step === "number" ? dataRecord.step : null;
        await tx.runEvent.create({
          data: {
            id: input.id,
            projectId,
            seq,
            time: new Date(input.time),
            type: input.type,
            data: JSON.stringify(input.data),
            surfaceOp: isSurface(input.type) ? (input.surfaceOp ?? { op: "append" }) : undefined,
            ignorable: input.ignorable ?? false,
            turn,
            step,
          },
        });
      }
    });
  };
  const previous = projectQueues.get(projectId) ?? Promise.resolve();
  const next = previous.then(task, task);
  projectQueues.set(
    projectId,
    next.then(
      () => undefined,
      () => undefined,
    ),
  );
  return next;
}

// ── 事件构建器（与博客 sessionEventBuilders 同形） ──

export function buildTurnStartEvent(params: { turn: number; time: number }): RunEventInput<"turn/start"> {
  return { id: createClientGeneratedId(), type: "turn/start", time: params.time, data: { turn: params.turn } };
}

export function buildTurnEndEvent(params: {
  turn: number;
  reason: TurnEndReason;
  errorCode?: string | null;
  time: number;
}): RunEventInput<"turn/end"> {
  return {
    id: createClientGeneratedId(),
    type: "turn/end",
    time: params.time,
    data: {
      turn: params.turn,
      reason: params.reason,
      ...(params.errorCode ? { errorCode: params.errorCode } : {}),
    },
  };
}

export function buildStepStartEvent(params: { turn: number; step: number; time: number }): RunEventInput<"step/start"> {
  return {
    id: createClientGeneratedId(),
    type: "step/start",
    time: params.time,
    data: { turn: params.turn, step: params.step },
  };
}

export function buildStepEndEvent(params: {
  turn: number;
  step: number;
  status: "ok" | "error" | "aborted";
  errorCode: string | null;
  time: number;
}): RunEventInput<"step/end"> {
  return {
    id: createClientGeneratedId(),
    type: "step/end",
    time: params.time,
    data: { turn: params.turn, step: params.step, status: params.status, errorCode: params.errorCode },
  };
}

export function buildSystemMessageEvent(params: {
  turn: number;
  step: number;
  text: string;
  time: number;
}): RunEventInput<"system/message"> {
  return {
    id: createClientGeneratedId(),
    type: "system/message",
    time: params.time,
    data: {
      turn: params.turn,
      step: params.step,
      message: {
        id: createClientGeneratedId(),
        role: "system",
        content: [{ type: "text", text: params.text }],
        source: { kind: "plugin", plugin: "atom-generation-system-prompt", form: "instructions" },
      },
    },
    surfaceOp: { op: "append" },
  };
}

export function buildUserMessageEvent(params: {
  turn: number;
  step: number;
  messageId: string;
  text: string;
  time: number;
  /** 非真人提问时的注入来源（如系统追加的思考约束提示），默认视为真人用户消息 */
  plugin?: { plugin: string; summary?: string };
}): RunEventInput<"user/message"> {
  return {
    id: createClientGeneratedId(),
    type: "user/message",
    time: params.time,
    data: {
      turn: params.turn,
      step: params.step,
      message: {
        id: params.messageId,
        role: "user",
        content: [{ type: "text", text: params.text }],
        source: params.plugin
          ? {
              kind: "plugin",
              plugin: params.plugin.plugin,
              form: "notice",
              ...(params.plugin.summary ? { summary: params.plugin.summary } : {}),
            }
          : { kind: "user" },
      },
    },
    surfaceOp: { op: "append" },
  };
}

export function buildAssistantMessageEvent(params: {
  turn: number;
  step: number;
  messageId: string;
  contentBlocks: readonly { type: "text" | "reasoning"; text: string; startedAt?: string; finishedAt?: string }[];
  toolCalls: readonly { id: string; name: string; rawArguments: string }[];
  provider: string;
  model: string;
  usage?: EventUsage;
  interrupted?: boolean;
  errorCode?: string | null;
  time: number;
}): RunEventInput<"assistant/message"> {
  const content: EventContentBlock[] = [
    ...params.contentBlocks.map((block): EventContentBlock =>
      block.type === "reasoning"
        ? {
            type: "reasoning",
            text: block.text,
            ...(block.startedAt ? { startedAt: block.startedAt } : {}),
            ...(block.finishedAt ? { finishedAt: block.finishedAt } : {}),
          }
        : { type: "text", text: block.text },
    ),
    ...params.toolCalls.map((call): EventContentBlock => ({
      type: "tool-call",
      id: call.id,
      name: call.name,
      arguments: call.rawArguments,
    })),
  ];
  return {
    id: createClientGeneratedId(),
    type: "assistant/message",
    time: params.time,
    data: {
      turn: params.turn,
      step: params.step,
      message: {
        id: params.messageId,
        role: "assistant",
        content,
        source: { kind: "model", provider: params.provider, model: params.model },
      },
      ...(params.usage ? { usage: params.usage } : {}),
      ...(params.interrupted ? { interrupted: true as const } : {}),
      ...(params.errorCode ? { errorCode: params.errorCode } : {}),
    },
    surfaceOp: { op: "append" },
  };
}

export function buildToolCallEvent(params: {
  turn: number;
  step: number;
  callId: string;
  name: string;
  arguments: string;
  time: number;
}): RunEventInput<"tool/call"> {
  return {
    id: createClientGeneratedId(),
    type: "tool/call",
    time: params.time,
    data: {
      turn: params.turn,
      step: params.step,
      callId: params.callId,
      name: params.name,
      arguments: params.arguments,
    },
  };
}

export function buildToolResultEvent(params: {
  turn: number;
  step: number;
  messageId: string;
  toolCallId: string;
  content: string;
  footnote?: string | null;
  isError: boolean;
  error?: { name: string; code: string; reason?: string } | null;
  time: number;
}): RunEventInput<"tool/result"> {
  return {
    id: createClientGeneratedId(),
    type: "tool/result",
    time: params.time,
    data: {
      turn: params.turn,
      step: params.step,
      message: {
        id: params.messageId,
        role: "user",
        content: [
          {
            type: "tool-result",
            toolCallId: params.toolCallId,
            content: [{ type: "text", text: params.content }],
            ...(params.footnote ? { footnote: params.footnote } : {}),
            ...(params.isError ? { isError: true } : {}),
          },
        ],
        source: { kind: "tool", callId: params.toolCallId },
      },
      ...(params.error ? { error: params.error } : {}),
    },
    surfaceOp: { op: "append" },
  };
}

export function buildAssistantCallFailedEvent(params: {
  turn: number;
  step: number;
  reason: string;
  retried?: boolean;
  time: number;
}): RunEventInput<"assistant/call-failed"> {
  return {
    id: createClientGeneratedId(),
    type: "assistant/call-failed",
    time: params.time,
    data: {
      turn: params.turn,
      step: params.step,
      reason: params.reason,
      ...(params.retried ? { retried: true as const } : {}),
    },
  };
}

export function buildLlmRetryEvent(params: {
  turn: number;
  step: number;
  attempt: number;
  reason: string;
  time: number;
}): RunEventInput<"llm/retry"> {
  return {
    id: createClientGeneratedId(),
    type: "llm/retry",
    time: params.time,
    data: { turn: params.turn, step: params.step, attempt: params.attempt, reason: params.reason },
  };
}

export function buildLlmRetryStartedEvent(params: {
  turn: number;
  step: number;
  attempt: number;
  time: number;
}): RunEventInput<"llm/retry-started"> {
  return {
    id: createClientGeneratedId(),
    type: "llm/retry-started",
    time: params.time,
    data: { turn: params.turn, step: params.step, attempt: params.attempt },
  };
}

export function buildNoticeEvent(params: { turn?: number; text: string; time: number }): RunEventInput<"app/notice"> {
  return {
    id: createClientGeneratedId(),
    type: "app/notice",
    time: params.time,
    data: { ...(typeof params.turn === "number" ? { turn: params.turn } : {}), text: params.text },
    ignorable: true,
  };
}
