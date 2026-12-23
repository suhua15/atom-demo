# Atom Demo

一个类似 [atoms.dev](https://atoms.dev) 的 AI Agent 建站 Demo：输入需求 → Agent 增量写文件 → 实时查看步骤与预览 → 继续对话迭代 → 版本分支/切换 → 发布为公开只读页面。

在线演示：<https://demo.example.com>

## 功能

- **对话生成**：DeepSeek 兼容接口；Agent 通过 `list_files` / `read_file` / `write_file` / `edit_file` / `delete_file` / `finish` 工具增量修改代码，`finish` 时按契约全量校验。
- **过程可视**：思考过程（可折叠）、正文、工具调用与结果、模型请求 按轮次展示；运行中增量步骤 + 轮询，可随时停止；超时/失败保留已产出内容并归档。
- **实时预览**：服务端把版本文件注入固定 scaffold（Babel + 自托管 React 18 ESM）返回 HTML；工作台在 `sandbox="allow-scripts allow-forms"` iframe 中预览，页面里直接跑 React。
- **版本控制**：每次生成产生不可变版本（`seq`、父版本、文件快照）；版本历史可预览任意版本、切换当前版本、基于历史版本继续分支。
- **手动编辑**：代码高亮查看/编辑，草稿预览（校验后渲染），可保存为手动编辑版本。
- **发布**：首次 Publish 生成 `/p/{slug}`，Update 切换线上版本，Unpublish 下线；线上页面只读，继续生成不影响线上。
- **事件日志**：`run_events` 只追加、项目内连号；对话气泡、步骤轨迹与模型上下文分别是两条独立投影，不直接依赖运行表。

## 技术栈

Next.js 16（App Router）、React 19、Prisma 6 + SQLite、highlight.js、react-markdown + remark-gfm、Tailwind 无（手写 CSS Modules）。

## 本地运行

```bash
pnpm install
cp .env.example .env   # 填入 LLM_API_KEY，按需调整 LLM_* 变量
pnpm exec prisma migrate deploy
pnpm dev
```

打开 <http://localhost:3000>。测试可指定端口与独立构建目录：`NEXT_DIST_DIR=.next-test pnpm exec next dev -p 3002`。

### 环境变量

| 变量 | 说明 |
|---|---|
| `DATABASE_URL` | SQLite 路径，默认 `file:./dev.db`；生产使用 `file:./prod.db` |
| `LLM_BASE_URL` | OpenAI 兼容接口地址，默认 `https://api.deepseek.com` |
| `LLM_MODEL` | 模型名，默认 `deepseek-flash` |
| `LLM_API_KEY` | 模型密钥（只放服务端环境变量） |
| `LLM_MAX_OUTPUT_TOKENS` | 单次模型调用输出上限，默认 `32768` |
| `LLM_THINKING` | `disabled` 关闭思考；默认不传 |
| `LLM_REQUEST_TIMEOUT_MS` | 单次上游请求超时，默认 `120000` |

## 目录

- `app/`：页面与 API（`/` 首页、`/project/[id]` 工作台、`/preview/[versionId]`、`/p/[slug]` 公开页、`/api/projects/**`）
- `lib/agent/`：工具集、模型循环、上游调用、事件构建、UI 投影（`projection.ts`）、模型上下文投影（`model-context.ts`）、实时步骤（`live.ts`）
- `lib/deploy.ts`：发布 slug 与下线/404 页面
- `prisma/`：schema 与迁移
- `scaffold/`：预览脚手架（`index.html` + 自托管 Babel）
- `public/vendor/`：自托管 React / ReactDOM ESM（importmap 指向本地，不依赖 esm.sh）
- `docs/`：里程碑、架构、设计文档

## 演示路径

1. 首页输入需求（如「做一个待办清单」）→ 自动进入工作台，左侧展示每轮步骤，右侧实时预览。
2. 继续输入修改（如「把标题改为我的待办」）→ 生成 v2，右上角版本下拉可查看历史版本、基于历史版本继续。
3. 点击右上角「发布」→ 生成公开链接 `/p/{slug}`；在无痕窗口打开验证。
4. 继续生成新版本后线上仍是旧版本；在发布面板点击「更新到当前版本」切换线上；「下线」后访问显示下线页，链接保留可重新发布。

## 部署（方案 A：自有服务器 PM2 + Nginx + certbot）

服务器：轻量云服务器 2 核 2G，`example.com` 已有博客运行在 3000 端口；本项目独立目录、独立 SQLite、端口 3001。

```bash
# 目录与依赖
mkdir -p /srv/atoms-demo && cd /srv/atoms-demo
# 同步代码/压缩包后写入 .env（DATABASE_URL="file:./prod.db"，填 LLM_*）
pnpm install --frozen-lockfile

# 迁移（首次会建表）
pnpm prisma:migrate

# 2G 约束：必须用 webpack + 1024MB 堆上限，且在业务低峰/停服时构建
pnpm exec prisma generate
pm2 stop atoms-demo || true
pnpm build:server

# 进程守护（fork 单实例，端口 3001，512M 重启上限）
pm2 start ecosystem.config.js
pm2 save
```

Nginx（`/etc/nginx/conf.d/demo.example.com.conf`）：

```nginx
server {
    server_name demo.example.com;
    location / {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
    client_max_body_size 5m;
    listen 80; # 随后由 certbot 改写为 443 + 重定向
}
```

```bash
nginx -t && nginx -s reload
certbot --nginx -d demo.example.com --non-interactive --agree-tos --redirect
```

备份（`/etc/cron.d/atoms-backup` 追加，保留 7 天）：

```cron
0 4 * * * root cd /srv/atoms-demo && sqlite3 prisma/prod.db ".backup /srv/backups/atoms-$(date +\%F).db" && find /srv/backups -name "atoms-*.db" -mtime +7 -delete
```

更新发布：同步代码 → `pnpm install --frozen-lockfile` → `pnpm prisma:migrate` → `pm2 stop atoms-demo` → `pnpm build:server` → `pm2 start ecosystem.config.js`（或 `pnpm pm2:reload`）。构建期间不要与博客的 `next build` 同时进行。

## Non-goals 与取舍

- **单用户、无注册/无隔离**：所有项目共享，任何访问者都能查看/修改/发布项目。仅为笔试演示，不是多租户产品。
- **不做配额/预扣费**：模型 key 配置在服务器环境变量，由后台限额之外自行控制；面试前注意成本。
- **不做代码沙箱执行**：生成代码只在浏览器 iframe（`allow-scripts allow-forms`，无同源权限）里运行，不接受任意服务端命令工具。
- **不做对象存储/多实例**：SQLite 单文件、PM2 单实例；WAL 下多读者并发、单写者，规模够 Demo 使用。
- **模型失败降级**：校验重试耗尽或上游异常时保存内置模板并标注，不白屏。
- **预览依赖自托管 React 18 ESM**：`public/vendor/*.mjs` 来自 esm.sh 的 bundled 产物，importmap 指向本地，离线/CDN 不可用时仍可渲染；Babel 同样位于 `scaffold/vendor/`。

## 验证

- 生成后刷新工作台/重启 PM2，项目、版本、发布状态仍在。
- 取消/超时后步骤不再显示“正在请求模型…”，已产出思考归档展示，版本保持不变。
- 发布 → 无痕窗口访问 `/p/{slug}` 页面交互正常；Update 后刷新可更新；Unpublish 显示下线页；不存在 slug 返回 404。
- 断网 CDN 时预览仍可渲染（React ESM 已本地化）。
