import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync, watch, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { buildPreview } from "./build-preview.mjs";

/**
 * 预览开发服务：静态托管 scaffold/，监听 ../example/src 与 index.html，
 * 防抖后重建 preview.html，并通过 SSE 通知页面整页刷新。零依赖。
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const exampleRoot = path.join(here, "..", "example");
const templatePath = path.join(here, "index.html");
const outputPath = path.join(here, "preview.html");
const port = Number(process.argv[2] || process.env.PORT || 4173);
const debounceMs = Number(process.env.DEBOUNCE_MS || 150);

const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
};

const clients = new Set();
const watchers = new Map();
let timer = null;

function log(msg) {
  console.log(`[dev] ${msg}`);
}

function isDir(full) {
  try {
    return statSync(full).isDirectory();
  } catch {
    return false;
  }
}

function collectDirs(root) {
  const dirs = [];
  const walk = (dir) => {
    dirs.push(dir);
    let entries = [];
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry);
      if (isDir(full)) walk(full);
    }
  };
  if (isDir(root)) walk(root);
  return dirs;
}

function syncWatchers() {
  const dirs = new Set(collectDirs(exampleRoot));
  for (const [dir, w] of watchers) {
    if (!dirs.has(dir)) {
      w.close();
      watchers.delete(dir);
    }
  }
  for (const dir of dirs) {
    if (watchers.has(dir)) continue;
    const w = watch(dir, () => {
      syncWatchers();
      schedule("file change");
    });
    watchers.set(dir, w);
  }
}

function schedule(reason) {
  clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    rebuild(reason);
  }, debounceMs);
}

function broadcast(data) {
  for (const res of clients) res.write(`data: ${data}\n\n`);
}

function rebuild(reason) {
  try {
    const count = buildPreview({ exampleRoot, templatePath, outputPath });
    log(`rebuilt preview.html (${count} files, ${reason})`);
    broadcast("reload");
  } catch (err) {
    log(`build failed: ${err.message}`);
  }
}

const injectTag = `<script>(()=>{const es=new EventSource("/__dev-events");es.onmessage=(e)=>{if(e.data==="reload")location.reload();};})();</script>`;

function injectHtml(html) {
  const idx = html.toLowerCase().lastIndexOf("</body>");
  return idx === -1 ? html + injectTag : html.slice(0, idx) + injectTag + html.slice(idx);
}

const server = createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");

  if (url.pathname === "/__dev-events") {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });
    res.write("retry: 500\n\n");
    clients.add(res);
    req.on("close", () => clients.delete(res));
    return;
  }

  let rel = decodeURIComponent(url.pathname);
  if (rel === "/") rel = "/preview.html";
  const filePath = path.resolve(here, "." + rel);
  if (filePath !== here && !filePath.startsWith(here + path.sep)) {
    res.writeHead(403);
    res.end("forbidden");
    return;
  }
  if (!existsSync(filePath) || isDir(filePath)) {
    res.writeHead(404);
    res.end("not found");
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const type = mime[ext] || "application/octet-stream";
  let body = readFileSync(filePath);
  if (ext === ".html") body = injectHtml(body.toString("utf8"));
  res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(body);
});

const keepalive = setInterval(() => {
  for (const res of clients) res.write(": ping\n\n");
}, 25000);
keepalive.unref();

syncWatchers();
try {
  watch(templatePath, () => schedule("index.html change"));
} catch (err) {
  log(`cannot watch index.html: ${err.message}`);
}
rebuild("initial");

function findListeners(port) {
  try {
    const out = execFileSync("lsof", ["-ti", `tcp:${port}`, "-sTCP:LISTEN"], { encoding: "utf8" });
    return out
      .split(/\s+/)
      .filter(Boolean)
      .map(Number)
      .filter((pid) => pid && pid !== process.pid);
  } catch {
    return [];
  }
}

async function ensurePortFree(port) {
  const pids = findListeners(port);
  if (!pids.length) return;
  log(`port ${port} in use, killing pid ${pids.join(", ")}`);
  for (const pid of pids) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {}
  }
  for (let i = 0; i < 50; i++) {
    if (!findListeners(port).length) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`port ${port} still in use after kill`);
}

await ensurePortFree(port);

server.listen(port, "127.0.0.1", () => {
  log(`http://127.0.0.1:${port}/preview.html`);
});

function shutdown() {
  clearInterval(keepalive);
  clearTimeout(timer);
  for (const w of watchers.values()) w.close();
  server.close();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
