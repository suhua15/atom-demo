const ALLOWED_EXTENSIONS = [".tsx", ".ts", ".css", ".module.css"];
const ALLOWED_BARE_IMPORTS = new Set(["react", "react-dom/client", "react/jsx-runtime"]);

export type ValidateResult =
  | { ok: true; files: Record<string, string> }
  | { ok: false; errors: string[] };

function hasAllowedExtension(filePath: string): boolean {
  return ALLOWED_EXTENSIONS.some((ext) => filePath.endsWith(ext));
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function extractImports(code: string): string[] {
  const specs: string[] = [];
  const patterns = [
    /(?:^|\n)\s*import\s+(?:type\s+)?(?:[\s\S]*?)\s+from\s+["']([^"']+)["']/g,
    /(?:^|\n)\s*import\s*["']([^"']+)["']/g,
    /\bexport\s+(?:type\s+)?(?:[\s\S]*?)\s+from\s+["']([^"']+)["']/g,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
  ];
  for (const pattern of patterns) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(code)) !== null) specs.push(match[1]);
  }
  return specs;
}

function normalizeRelative(fromFile: string, spec: string): string {
  const baseParts = fromFile.split("/");
  baseParts.pop();
  for (const part of spec.split("/")) {
    if (part === "." || part === "") continue;
    if (part === "..") baseParts.pop();
    else baseParts.push(part);
  }
  return baseParts.join("/");
}

/** 校验模型输出的 files 是否满足代码契约；返回错误列表（最多 20 条）。 */
export function validateFiles(rawFiles: unknown): ValidateResult {
  const errors: string[] = [];
  if (!isPlainObject(rawFiles)) {
    return { ok: false, errors: ["files 必须是对象：{ \"src/...\": \"文件内容\" }"] };
  }

  const files: Record<string, string> = {};
  for (const [filePath, content] of Object.entries(rawFiles)) {
    if (!filePath.startsWith("src/")) {
      errors.push(`${filePath}: 路径必须位于 src/ 下`);
      continue;
    }
    if (filePath.includes("..") || filePath.startsWith("/")) {
      errors.push(`${filePath}: 路径不合法`);
      continue;
    }
    if (!hasAllowedExtension(filePath)) {
      errors.push(`${filePath}: 仅支持 .tsx / .ts / .css / .module.css`);
      continue;
    }
    if (typeof content !== "string") {
      errors.push(`${filePath}: 文件内容必须是字符串`);
      continue;
    }
    files[filePath] = content;
  }

  if (!files["src/main.tsx"]) errors.push("缺少固定入口 src/main.tsx");
  if (!files["src/App.tsx"]) errors.push("缺少 src/App.tsx（需导出默认组件）");

  const dependencies = new Map<string, string[]>();
  for (const [filePath, content] of Object.entries(files)) {
    const isCss = filePath.endsWith(".css");
    const deps: string[] = [];

    if (isCss) {
      if (content.includes("@import")) errors.push(`${filePath}: 不支持 @import`);
      if (/url\(\s*["']?[^)]*["']?\s*\)/.test(content)) errors.push(`${filePath}: 不支持 url() 引用静态资源`);
      if (filePath.endsWith(".module.css") && content.includes(":global(")) {
        errors.push(`${filePath}: CSS Modules 不支持 :global()`);
      }
      if (filePath.endsWith(".module.css") && /composes\s*:/.test(content)) {
        errors.push(`${filePath}: CSS Modules 不支持 composes`);
      }
      dependencies.set(filePath, deps);
      continue;
    }

    if (/\benum\s+\w+/.test(content)) errors.push(`${filePath}: 禁止使用 enum`);
    if (/\bnamespace\s+\w+/.test(content)) errors.push(`${filePath}: 禁止使用 namespace`);

    for (const spec of extractImports(content)) {
      if (spec.startsWith("./") || spec.startsWith("../")) {
        if (!hasAllowedExtension(spec)) {
          errors.push(`${filePath}: 相对 import "${spec}" 必须带明确后缀`);
          continue;
        }
        const resolved = normalizeRelative(filePath, spec);
        if (!files[resolved]) {
          errors.push(`${filePath}: 引用的文件不存在 ${resolved}`);
          continue;
        }
        deps.push(resolved);
      } else if (!ALLOWED_BARE_IMPORTS.has(spec)) {
        errors.push(`${filePath}: 不允许导入 "${spec}"（仅允许 react / react-dom/client / react/jsx-runtime）`);
      }
    }
    dependencies.set(filePath, deps);
  }

  // 循环依赖检测（三色 DFS）
  const state = new Map<string, "visiting" | "done">();
  const stack: string[] = [];
  const visit = (filePath: string): void => {
    const current = state.get(filePath);
    if (current === "done") return;
    if (current === "visiting") {
      const cycleStart = stack.indexOf(filePath);
      errors.push(`检测到循环依赖：${[...stack.slice(cycleStart), filePath].join(" -> ")}`);
      return;
    }
    state.set(filePath, "visiting");
    stack.push(filePath);
    for (const dep of dependencies.get(filePath) ?? []) visit(dep);
    stack.pop();
    state.set(filePath, "done");
  };
  for (const filePath of dependencies.keys()) visit(filePath);

  return errors.length > 0 ? { ok: false, errors: errors.slice(0, 20) } : { ok: true, files };
}
