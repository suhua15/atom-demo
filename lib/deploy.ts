import { randomBytes } from "node:crypto";

const SLUG_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

export function generateSlug(length = 8): string {
  const bytes = randomBytes(length);
  let slug = "";
  for (let index = 0; index < length; index += 1) {
    slug += SLUG_ALPHABET[bytes[index] % SLUG_ALPHABET.length];
  }
  return slug;
}

export function publicPath(slug: string): string {
  return `/p/${slug}`;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function renderOfflineHtml(title: string): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)} · 已下线</title>
  <style>
    html, body { margin: 0; min-height: 100%; }
    body {
      display: flex; align-items: center; justify-content: center;
      min-height: 100vh; padding: 24px; box-sizing: border-box;
      background: #f7f7f5; color: #1c1c1a;
      font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
    }
    .card { max-width: 420px; text-align: center; }
    h1 { margin: 0 0 10px; font-size: 20px; font-weight: 600; }
    p { margin: 0; font-size: 14px; line-height: 1.65; color: #6b6b66; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${escapeHtml(title)}</h1>
    <p>该页面当前未发布或已下线。</p>
  </div>
</body>
</html>`;
}

export function renderNotFoundHtml(): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>页面不存在</title>
  <style>
    body {
      display: flex; align-items: center; justify-content: center;
      min-height: 100vh; margin: 0; padding: 24px; box-sizing: border-box;
      background: #f7f7f5; color: #1c1c1a;
      font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
    }
    .card { text-align: center; }
    h1 { margin: 0 0 10px; font-size: 20px; font-weight: 600; }
    p { margin: 0; font-size: 14px; color: #6b6b66; }
  </style>
</head>
<body>
  <div class="card">
    <h1>页面不存在</h1>
    <p>请检查链接是否正确。</p>
  </div>
</body>
</html>`;
}
