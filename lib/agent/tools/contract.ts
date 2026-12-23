/** OpenAI 兼容的函数工具声明 */
export interface AgentToolDeclaration {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export const TOOL_ERROR_CODE = {
  unknownTool: "unknown_tool",
  argumentsUnparsable: "arguments_unparsable",
  invalidArguments: "invalid_arguments",
  toolDuplicateCall: "tool_duplicate_call",
  invalidFiles: "invalid_files",
  sectionNotFound: "section_not_found",
} as const;

/** 本轮调用的语义指纹：工具名 + 键排序后的参数 JSON */
export function buildToolFingerprint(toolName: string, effectiveArguments: Record<string, unknown>): string {
  const sorted = Object.fromEntries(
    Object.keys(effectiveArguments)
      .sort()
      .map((key) => [key, effectiveArguments[key]]),
  );
  return `${toolName}:${JSON.stringify(sorted)}`;
}
