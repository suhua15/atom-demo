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

export const MAX_OUTPUT_TOKENS = 8192;
