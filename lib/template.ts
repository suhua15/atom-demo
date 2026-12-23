import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

export type TemplateFiles = Record<string, string>;

/**
 * 读取 example/src 作为内置模板文件映射（key 形如 src/App.tsx）。
 * 模板同时用于 M1 的首版本与 M2 的模型降级。
 */
export function loadTemplateFiles(): TemplateFiles {
  const exampleRoot = path.join(process.cwd(), "example");
  const srcDir = path.join(exampleRoot, "src");
  const files: TemplateFiles = {};

  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = path.join(dir, entry);
      if (statSync(full).isDirectory()) {
        walk(full);
      } else {
        const key = path.relative(exampleRoot, full).split(path.sep).join("/");
        files[key] = readFileSync(full, "utf8");
      }
    }
  };

  walk(srcDir);
  return files;
}
