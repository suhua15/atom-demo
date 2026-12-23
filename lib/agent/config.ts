import type { AgentModelChannel } from "@/lib/agent/driver/channelRequest";

const DEFAULT_BASE_URL = "https://api.deepseek.com";
const DEFAULT_MODEL = "deepseek-flash";

/** 读取服务端 LLM 配置（DeepSeek OpenAI 兼容接口，与博客一致）；缺少 Key 时抛错由调用方降级。 */
export function readModelChannel(): AgentModelChannel {
  const apiKey = process.env.LLM_API_KEY?.trim();
  if (!apiKey) throw new Error("未配置 LLM_API_KEY");
  const baseUrl = (process.env.LLM_BASE_URL?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, "");
  const model = process.env.LLM_MODEL?.trim() || DEFAULT_MODEL;
  return { baseUrl, apiKey, model };
}

/** 单次模型调用输出上限：推理模型的思考与正文/工具调用共用该额度，默认 32K（DeepSeek 支持到 64K）。 */
export function readMaxOutputTokens(): number {
  const raw = Number(process.env.LLM_MAX_OUTPUT_TOKENS);
  return Number.isFinite(raw) && raw >= 1024 ? Math.floor(raw) : 32768;
}

/** DeepSeek thinking 参数：默认交给模型默认行为；可设 LLM_THINKING=disabled 关闭思考（更快、更省）。 */
export function readThinkingOption(): { type: "enabled" | "disabled" } | null {
  const raw = process.env.LLM_THINKING?.trim().toLowerCase();
  if (raw === "disabled") return { type: "disabled" };
  if (raw === "enabled") return { type: "enabled" };
  return null;
}

/** 单次上游请求的三档墙钟：代码生成比问答长，默认总时长 120s（LLM_REQUEST_TIMEOUT_MS 可调）。 */
export function readRequestWallClock(): { firstEventMs: number; idleMs: number; totalMs: number } {
  const raw = Number(process.env.LLM_REQUEST_TIMEOUT_MS);
  const totalMs = Number.isFinite(raw) && raw >= 1000 ? Math.floor(raw) : 120_000;
  return { firstEventMs: 30_000, idleMs: 20_000, totalMs };
}
