import type { LoopToolCall, LoopToolResult } from "@/lib/agent/loop/agentLoop";
import { buildToolFingerprint, TOOL_ERROR_CODE, type AgentToolDeclaration } from "./contract";
import { validateFiles } from "@/lib/agent/validate-files";

export const FINALIZE_SITE_TOOL_NAME = "finalize_site";

export const AGENT_TOOL_DECLARATIONS: readonly AgentToolDeclaration[] = [
  {
    type: "function",
    function: {
      name: FINALIZE_SITE_TOOL_NAME,
      description:
        "提交生成的应用文件并触发服务端契约校验。校验通过后本次生成结束；校验失败会返回错误列表，请修正后再次调用。",
      parameters: {
        type: "object",
        properties: {
          files: {
            type: "object",
            description: '完整的 src 文件映射，例如 { "src/main.tsx": "...", "src/App.tsx": "..." }',
            additionalProperties: { type: "string" },
          },
          summary: {
            type: "string",
            description: "一句话说明这次生成/修改了什么",
          },
        },
        required: ["files"],
        additionalProperties: false,
      },
    },
  },
];

const UNKNOWN_TOOL_FOOTNOTE = "【执行失败】不存在该工具。请调用 finalize_site 提交结果。";
const UNPARSABLE_ARGUMENTS_FOOTNOTE = "【执行失败】入参不是合法 JSON，请修正后重新调用 finalize_site。";
const DUPLICATE_CALL_REFUSAL_COUNT = 2;

export interface ToolContext {
  files: Record<string, string> | null;
  summary: string | null;
}

function failure(
  toolCall: LoopToolCall,
  errorCode: string,
  content: string,
  footnote: string,
): LoopToolResult {
  return { toolCallId: toolCall.id, name: toolCall.name, content, status: "error", errorCode, footnote };
}

/** 工具闸门：未知工具 / 入参 / 指纹去重 → 执行 finalize_site 契约校验。 */
export async function executeToolCall(params: {
  toolCall: LoopToolCall;
  fingerprints: Map<string, number>;
  context: ToolContext;
}): Promise<LoopToolResult> {
  const { toolCall, fingerprints, context } = params;

  if (toolCall.name !== FINALIZE_SITE_TOOL_NAME) {
    return failure(toolCall, TOOL_ERROR_CODE.unknownTool, "", UNKNOWN_TOOL_FOOTNOTE);
  }
  if (toolCall.parseError) {
    return failure(
      toolCall,
      TOOL_ERROR_CODE.argumentsUnparsable,
      `解析失败原因：${toolCall.parseError}`,
      UNPARSABLE_ARGUMENTS_FOOTNOTE,
    );
  }

  const args = toolCall.arguments ?? {};
  const unknownKeys = Object.keys(args).filter((key) => key !== "files" && key !== "summary");
  if (unknownKeys.length > 0) {
    return failure(toolCall, TOOL_ERROR_CODE.invalidArguments, `未声明的入参：${unknownKeys.join(", ")}`, "");
  }
  if (typeof args.summary !== "undefined" && typeof args.summary !== "string") {
    return failure(toolCall, TOOL_ERROR_CODE.invalidArguments, "summary 必须是字符串", "");
  }

  const fingerprint = buildToolFingerprint(toolCall.name, args);
  const previousCount = fingerprints.get(fingerprint) ?? 0;
  if (previousCount >= DUPLICATE_CALL_REFUSAL_COUNT) {
    return failure(toolCall, TOOL_ERROR_CODE.toolDuplicateCall, "", "相同入参已重复提交，请修正内容后再试。");
  }
  fingerprints.set(fingerprint, previousCount + 1);

  const result = validateFiles(args.files);
  if (!result.ok) {
    return failure(
      toolCall,
      TOOL_ERROR_CODE.invalidFiles,
      `校验失败，请修正以下问题后再次调用 finalize_site：\n${result.errors.map((error) => `- ${error}`).join("\n")}`,
      "",
    );
  }

  context.files = result.files;
  context.summary = typeof args.summary === "string" ? args.summary : null;
  return {
    toolCallId: toolCall.id,
    name: toolCall.name,
    content: "校验通过，文件已接收。请直接简短总结，不要再次调用工具。",
    status: "ok",
    errorCode: null,
    footnote: null,
  };
}
