import { createHighlighter, type Highlighter } from "shiki";

const THEME = "github-light";

let highlighterPromise: Promise<Highlighter> | null = null;

function getHighlighter(): Promise<Highlighter> {
  highlighterPromise ??= createHighlighter({
    themes: [THEME],
    langs: ["tsx", "typescript", "css"],
  });
  return highlighterPromise;
}

function langFor(filePath: string): "tsx" | "typescript" | "css" {
  if (filePath.endsWith(".tsx")) return "tsx";
  if (filePath.endsWith(".css")) return "css";
  return "typescript";
}

/** 用 shiki 在服务端把版本文件渲染成高亮 HTML 映射，客户端只负责展示。 */
export async function highlightFiles(files: Record<string, string>): Promise<Record<string, string>> {
  const highlighter = await getHighlighter();
  const entries = await Promise.all(
    Object.entries(files).map(async ([filePath, code]) => {
      const html = highlighter.codeToHtml(code, { lang: langFor(filePath), theme: THEME });
      return [filePath, html] as const;
    }),
  );
  return Object.fromEntries(entries);
}
