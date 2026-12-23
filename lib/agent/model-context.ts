import { prisma } from "@/lib/db";
import type { LoopMessage } from "@/lib/agent/loop/agentLoop";
import { GENERATION_SYSTEM_PROMPT } from "@/lib/agent/prompt";

/**
 * 模型上下文投影（对齐博客 context/chatMessages.ts）：
 * 只从 run_events 投影“要发给模型的历史对话”，与 UI 投影（projection.ts 的气泡/步骤）互不依赖。
 *
 * 规则：
 * - 只取真人 user/message（排除 plugin 注入的纠偏/思考提示）；
 * - 每轮取最后一条非空 assistant 文本作为回复（跳过 reasoning/tool-call 块，也不回放工具调用——当前版本文件作为基线单独给）；
 * - 带 errorCode / interrupted 的半截 assistant 消息（超时/取消产物）不进历史，避免干扰模型；
 * - 历史只取 turn < 当前轮，当轮提问不重复进入历史（当前轮 user/message 已在开轮事件里）。
 */

function readRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function readMessageText(message: Record<string, unknown>): string {
  const content = message.content;
  if (!Array.isArray(content)) return "";
  return content
    .map((block: unknown) => {
      const record = readRecord(block);
      if (!record) return "";
      if (record.type === "text" && typeof record.text === "string") return record.text;
      return "";
    })
    .join("")
    .trim();
}

export interface RawEventRow {
  type: string;
  data: string;
}

export function buildModelHistoryMessages(rows: readonly RawEventRow[]): LoopMessage[] {
  const turns = new Map<number, { user?: string; assistant?: string }>();

  for (const row of rows) {
    let data: unknown;
    try {
      data = JSON.parse(row.data);
    } catch {
      continue;
    }
    const record = readRecord(data);
    if (!record) continue;
    const turn = typeof record.turn === "number" ? record.turn : null;
    if (turn === null) continue;
    const state = turns.get(turn) ?? {};

    if (row.type === "user/message") {
      const message = readRecord(record.message);
      if (!message) continue;
      const source = readRecord(message.source);
      if (!source || source.kind !== "user") continue;
      const text = readMessageText(message);
      if (text) state.user = text;
    } else if (row.type === "assistant/message") {
      // 半截消息（超时/取消/截断）不进入模型历史
      if (record.errorCode || record.interrupted) continue;
      const message = readRecord(record.message);
      if (!message) continue;
      const text = readMessageText(message);
      if (text) state.assistant = text;
    }
    turns.set(turn, state);
  }

  const messages: LoopMessage[] = [];
  for (const turn of [...turns.keys()].sort((a, b) => a - b)) {
    const state = turns.get(turn);
    if (!state) continue;
    if (state.user) messages.push({ role: "user", content: state.user });
    if (state.assistant) messages.push({ role: "assistant", content: state.assistant, toolCalls: [] });
  }
  return messages;
}

export function buildCurrentUserContent(
  prompt: string,
  parentFiles: Record<string, string> | null,
): string {
  if (!parentFiles) return `用户需求：\n${prompt}`;
  return `当前版本文件（完整基线，请在此基础上修改）：\n${JSON.stringify(parentFiles)}\n\n用户需求：\n${prompt}`;
}

/** 装配本轮发给模型的完整上下文：system + 历史投影 + 当前轮（基线文件 + 提问）。 */
export async function buildModelMessages(params: {
  projectId: string;
  turn: number;
  prompt: string;
  parentFiles: Record<string, string> | null;
}): Promise<LoopMessage[]> {
  const rows = await prisma.runEvent.findMany({
    where: { projectId: params.projectId, turn: { lt: params.turn } },
    orderBy: { seq: "asc" },
    select: { type: true, data: true },
  });
  const history = buildModelHistoryMessages(rows);
  return [
    { role: "system", content: GENERATION_SYSTEM_PROMPT },
    ...history,
    { role: "user", content: buildCurrentUserContent(params.prompt, params.parentFiles) },
  ];
}
