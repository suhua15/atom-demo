import type { LoopToolCall, LoopToolResult } from "@/lib/agent/loop/agentLoop";
import { buildToolFingerprint, TOOL_ERROR_CODE, type AgentToolDeclaration } from "./contract";
import { validateFiles } from "@/lib/agent/validate-files";

export const TOOLS = {
  listFiles: "list_files",
  readFile: "read_file",
  writeFile: "write_file",
  editFile: "edit_file",
  deleteFile: "delete_file",
  finish: "finish",
} as const;

const ALLOWED_EXTENSIONS = [".tsx", ".ts", ".css", ".module.css"];
const MAX_FILE_CHARS = 200_000;
const MAX_FILES = 40;

export const AGENT_TOOL_DECLARATIONS: readonly AgentToolDeclaration[] = [
  {
    type: "function",
    function: {
      name: TOOLS.listFiles,
      description: "列出当前工作区里的全部源文件路径与字符数。",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: TOOLS.readFile,
      description: "读取一个源文件的完整内容。修改前先读，避免凭空猜测。",
      parameters: {
        type: "object",
        properties: { path: { type: "string", description: "例如 src/App.tsx" } },
        required: ["path"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: TOOLS.writeFile,
      description: "创建或覆盖一个源文件。路径必须位于 src/ 下，扩展名限 .tsx/.ts/.css/.module.css。",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "例如 src/App.tsx" },
          content: { type: "string", description: "完整文件内容" },
        },
        required: ["path", "content"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: TOOLS.editFile,
      description: "对已有文件做局部字符串替换。old_string 必须唯一匹配（或用 replace_all）。",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string" },
          old_string: { type: "string" },
          new_string: { type: "string" },
          replace_all: { type: "boolean", description: "是否替换全部匹配，默认 false" },
        },
        required: ["path", "old_string", "new_string"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: TOOLS.deleteFile,
      description: "删除一个源文件。",
      parameters: {
        type: "object",
        properties: { path: { type: "string" } },
        required: ["path"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: TOOLS.finish,
      description: "声明本轮代码修改完成。服务端会按代码契约校验工作区全部文件（入口、import、循环依赖等），校验通过后保存新版本。",
      parameters: {
        type: "object",
        properties: { summary: { type: "string", description: "一句话总结本次生成/修改" } },
        required: ["summary"],
        additionalProperties: false,
      },
    },
  },
];

export interface ToolContext {
  files: Record<string, string>;
  summary: string | null;
  finished: boolean;
}

const UNKNOWN_TOOL_FOOTNOTE = "【执行失败】不存在该工具。请使用已声明的工具。";
const UNPARSABLE_ARGUMENTS_FOOTNOTE = "【执行失败】入参不是合法 JSON，请修正后重新调用。";

function failure(
  toolCall: LoopToolCall,
  errorCode: string,
  content: string,
  footnote: string,
): LoopToolResult {
  return { toolCallId: toolCall.id, name: toolCall.name, content, status: "error", errorCode, footnote };
}

function ok(toolCall: LoopToolCall, content: string): LoopToolResult {
  return { toolCallId: toolCall.id, name: toolCall.name, content, status: "ok", errorCode: null, footnote: null };
}

function checkPath(path: unknown): { ok: true; path: string } | { ok: false; message: string } {
  if (typeof path !== "string" || path.length === 0) return { ok: false, message: "path 必须是非空字符串" };
  if (!path.startsWith("src/")) return { ok: false, message: "路径必须位于 src/ 下" };
  if (path.includes("..") || path.startsWith("/")) return { ok: false, message: "路径不合法" };
  if (!ALLOWED_EXTENSIONS.some((ext) => path.endsWith(ext))) {
    return { ok: false, message: "仅支持 .tsx / .ts / .css / .module.css" };
  }
  return { ok: true, path };
}

function hasUnexpectedKeys(args: Record<string, unknown>, allowed: readonly string[]): string | null {
  const extra = Object.keys(args).filter((key) => !allowed.includes(key));
  return extra.length > 0 ? `未声明的入参：${extra.join(", ")}` : null;
}

function truncateText(text: string, max = 8000): string {
  return text.length > max ? `${text.slice(0, max)}\n…（已截断，共 ${text.length} 字符）` : text;
}

/** 工具闸门：未知工具 / 入参 / 指纹去重（写操作）/ 分发到具体工具。 */
export async function executeToolCall(params: {
  toolCall: LoopToolCall;
  fingerprints: Map<string, number>;
  context: ToolContext;
}): Promise<LoopToolResult> {
  const { toolCall, fingerprints, context } = params;
  const known: readonly string[] = Object.values(TOOLS);
  if (!known.includes(toolCall.name)) {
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

  const dedupeEnabled = toolCall.name !== TOOLS.readFile && toolCall.name !== TOOLS.listFiles;
  if (dedupeEnabled) {
    const fingerprint = buildToolFingerprint(toolCall.name, args);
    const count = fingerprints.get(fingerprint) ?? 0;
    if (count >= 2) {
      return failure(toolCall, TOOL_ERROR_CODE.toolDuplicateCall, "", "相同入参已重复调用多次，请换一种做法。");
    }
    fingerprints.set(fingerprint, count + 1);
  }

  if (toolCall.name === TOOLS.listFiles) {
    const extra = hasUnexpectedKeys(args, []);
    if (extra) return failure(toolCall, TOOL_ERROR_CODE.invalidArguments, extra, "");
    const lines = Object.keys(context.files)
      .sort()
      .map((path) => `${path}（${context.files[path].length} 字符）`);
    return ok(toolCall, lines.length > 0 ? lines.join("\n") : "（工作区为空，尚未创建任何文件）");
  }

  if (toolCall.name === TOOLS.readFile) {
    const extra = hasUnexpectedKeys(args, ["path"]);
    if (extra) return failure(toolCall, TOOL_ERROR_CODE.invalidArguments, extra, "");
    const checked = checkPath(args.path);
    if (!checked.ok) return failure(toolCall, TOOL_ERROR_CODE.invalidArguments, checked.message, "");
    const content = context.files[checked.path];
    if (content === undefined) {
      return failure(toolCall, TOOL_ERROR_CODE.invalidArguments, `文件不存在：${checked.path}`, "可先调用 list_files 查看已有文件。");
    }
    return ok(toolCall, truncateText(content));
  }

  if (toolCall.name === TOOLS.writeFile) {
    const extra = hasUnexpectedKeys(args, ["path", "content"]);
    if (extra) return failure(toolCall, TOOL_ERROR_CODE.invalidArguments, extra, "");
    const checked = checkPath(args.path);
    if (!checked.ok) return failure(toolCall, TOOL_ERROR_CODE.invalidArguments, checked.message, "");
    if (typeof args.content !== "string") {
      return failure(toolCall, TOOL_ERROR_CODE.invalidArguments, "content 必须是字符串", "");
    }
    if (args.content.length > MAX_FILE_CHARS) {
      return failure(toolCall, TOOL_ERROR_CODE.invalidArguments, `单个文件不能超过 ${MAX_FILE_CHARS} 字符`, "");
    }
    const isNew = context.files[checked.path] === undefined;
    if (isNew && Object.keys(context.files).length >= MAX_FILES) {
      return failure(toolCall, TOOL_ERROR_CODE.invalidArguments, `文件数量不能超过 ${MAX_FILES} 个`, "");
    }
    context.files[checked.path] = args.content;
    return ok(toolCall, `已${isNew ? "创建" : "覆盖"} ${checked.path}（${args.content.length} 字符）`);
  }

  if (toolCall.name === TOOLS.editFile) {
    const extra = hasUnexpectedKeys(args, ["path", "old_string", "new_string", "replace_all"]);
    if (extra) return failure(toolCall, TOOL_ERROR_CODE.invalidArguments, extra, "");
    const checked = checkPath(args.path);
    if (!checked.ok) return failure(toolCall, TOOL_ERROR_CODE.invalidArguments, checked.message, "");
    if (typeof args.old_string !== "string" || args.old_string.length === 0) {
      return failure(toolCall, TOOL_ERROR_CODE.invalidArguments, "old_string 必须是非空字符串", "");
    }
    if (typeof args.new_string !== "string") {
      return failure(toolCall, TOOL_ERROR_CODE.invalidArguments, "new_string 必须是字符串", "");
    }
    if (typeof args.replace_all !== "undefined" && typeof args.replace_all !== "boolean") {
      return failure(toolCall, TOOL_ERROR_CODE.invalidArguments, "replace_all 必须是布尔值", "");
    }
    const existing = context.files[checked.path];
    if (existing === undefined) {
      return failure(toolCall, TOOL_ERROR_CODE.invalidArguments, `文件不存在：${checked.path}`, "可先用 write_file 创建。");
    }
    const oldString = args.old_string;
    const newString = args.new_string;
    const occurrences = existing.split(oldString).length - 1;
    if (occurrences === 0) {
      return failure(toolCall, TOOL_ERROR_CODE.invalidArguments, "old_string 在文件中不存在，请先 read_file 核对内容", "");
    }
    const replaceAll = args.replace_all === true;
    if (occurrences > 1 && !replaceAll) {
      return failure(
        toolCall,
        TOOL_ERROR_CODE.invalidArguments,
        `old_string 出现 ${occurrences} 次，请提供更长的唯一片段或设置 replace_all: true`,
        "",
      );
    }
    const updated = replaceAll
      ? existing.split(oldString).join(newString)
      : existing.replace(oldString, () => newString);
    if (updated.length > MAX_FILE_CHARS) {
      return failure(toolCall, TOOL_ERROR_CODE.invalidArguments, `修改后文件不能超过 ${MAX_FILE_CHARS} 字符`, "");
    }
    context.files[checked.path] = updated;
    return ok(toolCall, `已修改 ${checked.path}（替换 ${replaceAll ? occurrences : 1} 处）`);
  }

  if (toolCall.name === TOOLS.deleteFile) {
    const extra = hasUnexpectedKeys(args, ["path"]);
    if (extra) return failure(toolCall, TOOL_ERROR_CODE.invalidArguments, extra, "");
    const checked = checkPath(args.path);
    if (!checked.ok) return failure(toolCall, TOOL_ERROR_CODE.invalidArguments, checked.message, "");
    if (context.files[checked.path] === undefined) {
      return failure(toolCall, TOOL_ERROR_CODE.invalidArguments, `文件不存在：${checked.path}`, "");
    }
    delete context.files[checked.path];
    return ok(toolCall, `已删除 ${checked.path}`);
  }

  // finish
  const extra = hasUnexpectedKeys(args, ["summary"]);
  if (extra) return failure(toolCall, TOOL_ERROR_CODE.invalidArguments, extra, "");
  if (typeof args.summary !== "string" || args.summary.trim().length === 0) {
    return failure(toolCall, TOOL_ERROR_CODE.invalidArguments, "summary 必须是非空字符串", "");
  }
  const validation = validateFiles(context.files);
  if (!validation.ok) {
    return failure(
      toolCall,
      TOOL_ERROR_CODE.invalidFiles,
      `校验失败，请修正以下问题后再次调用 finish：\n${validation.errors.map((error) => `- ${error}`).join("\n")}`,
      "",
    );
  }
  context.finished = true;
  context.summary = args.summary.trim();
  return ok(toolCall, "校验通过，文件已提交。请直接简短总结，不要再调用工具。");
}
