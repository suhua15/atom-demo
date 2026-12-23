import { readFileSync } from "node:fs";
import path from "node:path";

export const DEFAULT_ENTRY = "src/main.tsx";

function escapeScriptJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/** 把版本 files 注入固定脚手架模板，返回可独立渲染的 HTML；Babel 改为绝对路径以适配 /preview/*。 */
export function renderPreviewHtml(files: Record<string, string>, entry = DEFAULT_ENTRY): string {
  const templatePath = path.join(process.cwd(), "scaffold", "index.html");
  const template = readFileSync(templatePath, "utf8");

  return template
    .replace("/*__FILES__*/{}", escapeScriptJson(files))
    .replace('/*__ENTRY__*/"src/main.tsx"', escapeScriptJson(entry))
    .replace('src="./vendor/babel.min.js"', 'src="/scaffold/vendor/babel.min.js"');
}
