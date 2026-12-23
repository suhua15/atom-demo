import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

function collectFiles(srcDir, baseDir) {
  const result = {};
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      const full = path.join(dir, entry);
      if (statSync(full).isDirectory()) {
        walk(full);
      } else {
        const relative = path.relative(baseDir, full).split(path.sep).join("/");
        result[relative] = readFileSync(full, "utf8");
      }
    }
  };
  walk(srcDir);
  return result;
}

/** 把 exampleRoot/src 下文件注入模板，生成可独立打开的 preview.html；返回注入的文件数。 */
export function buildPreview({ exampleRoot, templatePath, outputPath }) {
  const files = collectFiles(path.join(exampleRoot, "src"), exampleRoot);
  const template = readFileSync(templatePath, "utf8");
  const filesJson = JSON.stringify(files).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

  const output = template
    .replace("/*__FILES__*/{}", filesJson)
    .replace("/*__ENTRY__*/\"src/main.tsx\"", JSON.stringify("src/main.tsx"));

  writeFileSync(outputPath, output, "utf8");
  return Object.keys(files).length;
}

const here = path.dirname(fileURLToPath(import.meta.url));

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const exampleRoot = path.resolve(process.argv[2] || path.join(here, "..", "example"));
  const templatePath = path.join(here, "index.html");
  const outputPath = path.resolve(process.argv[3] || path.join(here, "preview.html"));
  const count = buildPreview({ exampleRoot, templatePath, outputPath });
  console.log(`written ${path.relative(process.cwd(), outputPath)} (${count} files)`);
}
