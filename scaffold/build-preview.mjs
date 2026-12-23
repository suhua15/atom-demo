import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(process.argv[2] || path.join(here, "example"));
const templatePath = path.join(here, "index.html");
const outputPath = path.resolve(process.argv[3] || path.join(here, "preview.html"));

function collectFiles(rootDir) {
  const result = {};
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      const full = path.join(dir, entry);
      if (statSync(full).isDirectory()) {
        walk(full);
      } else {
        const relative = path.relative(projectRoot, full).split(path.sep).join("/");
        result[relative] = readFileSync(full, "utf8");
      }
    }
  };
  walk(rootDir);
  return result;
}

const files = collectFiles(path.join(projectRoot, "src"));
const template = readFileSync(templatePath, "utf8");
const filesJson = JSON.stringify(files).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

const output = template
  .replace("/*__FILES__*/{}", filesJson)
  .replace("/*__ENTRY__*/\"src/main.tsx\"", JSON.stringify("src/main.tsx"));

writeFileSync(outputPath, output, "utf8");
console.log(`written ${path.relative(process.cwd(), outputPath)} (${Object.keys(files).length} files)`);
