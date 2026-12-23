# Atoms 复刻 Demo — 交接文档

> 更新：2026-12-23。项目根：`/path/to/Desktop/ForkDev/00-Note/28-面试/26-12/深度赋能/atom-demo`
> 本文档是当前进度、已定方案、约束与后续工作的唯一交接说明。新开 Agent 先读本文档，再读 `scaffold/` 下文件。

---

## 1. 任务背景

- 对象：**深度赋能**（Atoms 平台团队）笔试。
- 目标：做一个与 [atoms.dev](https://atoms.dev/zh) 类似的 **AI Agent 建站/应用平台 Demo**。
- 笔试硬性要求：
  1. 真实交互，不是纯静态展示；
  2. 数据持久化（技术不限）；
  3. 时间资源允许下，覆盖基本使用流程（初始化 / 核心主流程）及至少一个延展能力；
  4. 提供可测试的**在线访问链接**；
  5. 功能实际可用，不是 PoC；**无需注册功能**。

已研究过 Atoms 的能力与流程（帮助中心文档），核心链路是：描述 → 检查 → 修改 → 测试 → 发布 → 验证 → 更新。Atoms 关键能力包括：多智能体团队、Build/Plan、Preview、可视化编辑、版本历史（Restore/Remix）、Atoms Cloud（DB/Auth/Storage/Keys/Email/Jobs）、连接器、Publish/Update/自定义域名、协作/分享/计费。

---

## 2. 已确定的方案（关键决策）

### 2.1 产品范围

- **无注册**：首次访问下发匿名 `session_id` cookie，自动创建会话；项目按会话隔离（避免多个访客互相修改/删除演示数据）。不建 `users` 表。
- **单工作区**：不做多工作区、权限、协作、计费。
- **核心主流程（P0）**：
  1. Home 输入需求 → 创建项目 + 首条消息；
  2. Agent 生成网站：活动步骤落库（分析 / 生成 / 校验），失败可重试，模型不可用时降级模板并标注；
  3. 生成结果以版本保存，右侧 Preview iframe 展示；
  4. 继续对话迭代 → 生成新版本；
  5. Publish → `/p/{slug}` 公开访问；Update 推送新版本；Unpublish 下线；
  6. SQLite 持久化，重启不丢。
- **延展能力（P1，唯一）**：**版本控制**。
  - 每次生成产生不可变版本（完整文件快照），记录 `parent_version_id`；
  - 版本列表可预览任意历史版本；
  - 点击历史版本「基于此版本继续」→ 后续对话从该版本分支生成新版本，旧版本保留；
  - 可发布当前版本或指定历史版本；Update / Unpublish 语义同上；
  - 线上与工作版本分离：`current_version_id` 与 `deployments.live_version_id` 分离。
- **明确不做（Non-goals）**：可视化元素编辑、Theme、Plan 审批、Team Mode 多智能体、深研、Race Mode、消息队列/中断恢复、登录注册、权限、协作、计费/积分、连接器、Atoms Cloud、自定义域名、Analytics/SEO/Ads、多文件项目构建流水线、每站点独立部署、原生 App/Video/Slides。

### 2.2 生成物形态：运行时编译的多文件 TSX

经过讨论，否定「AI 只填充固定页面 Schema」方案（表达力不够、像模板填空），也否定「AI 输出单文件整页 HTML」（不易写组件）。最终方案：

- 平台固定提供 `scaffold/index.html`（**Agent 不可修改**）：importmap + Babel Standalone + 内联加载器；
- Agent 只写 `src/` 下的业务代码：`.tsx` / `.ts` / `.css` / `.module.css`；
- 版本快照存完整 `files` 映射（JSON），入口固定 `src/main.tsx`；
- 浏览器内：fetch/inline 源码 → Babel 编译 TSX 为 ESM → 相对 import 递归编译并重写为 Blob URL → 动态 `import()` 入口；
- React 走 esm.sh importmap（`react@18.3.1`、`react/jsx-runtime`、`react-dom/client`）；
- 预览地址 `/preview/{versionId}`；发布地址 `/p/{slug}`；
- 发布 = `deployments.live_version_id` 指向某个不可变版本；`/p/{slug}` 读取该版本文件 + scaffold 渲染返回；
- 生成结果**不落独立站点目录、不单独 build、不单独起进程**。

### 2.3 代码契约（写进未来 LLM system prompt + 服务端校验）

- 只输出 `files` 对象，路径限定 `src/**`，扩展名 `.tsx` / `.ts` / `.css` / `.module.css`；
- 固定入口 `src/main.tsx`，`src/App.tsx` 导出默认组件；
- 禁止输出/修改 `index.html`、`package.json`；
- 相对 import 必须带明确后缀（`.tsx` / `.ts` / `.css` / `.module.css`）；
- 禁止循环依赖；
- 禁止导入 CSS 以外的静态资源（svg/png 等）；
- CSS：
  - 普通 CSS：`import "./styles.css"`（副作用导入，全局作用域）；
  - CSS Modules：`import styles from "./App.module.css"`，仅支持普通类选择器（不支持 `:global(...)`、`composes`、`@import`、相对 `url()`）；
- 只能 import 白名单：`react`、`react-dom/client`、`react/jsx-runtime`，以及后续预置第三方库（如果要加，需补 importmap 白名单）；
- TS 特性限制：禁止 `enum`、`namespace`、装饰器、`const enum`；类型导入用 `import type`。

### 2.4 数据模型（计划 Prisma + SQLite）

| 表 | 关键字段 |
|---|---|
| `sessions` | id, created_at（匿名 cookie 会话） |
| `projects` | id, session_id, name, current_version_id, created_at |
| `messages` | id, project_id, role, content, steps_json, created_at |
| `versions` | id, project_id, seq, parent_version_id, name, prompt, files_json, entry, scaffold_ver, created_at |
| `deployments` | id, project_id, slug unique, live_version_id, status live/unpublished, updated_at |

要点：版本只追加不修改；任务收尾批量落库，避免逐步写事务抢 SQLite 写锁；`/p/*` 只读且校验 slug，编辑接口校验 session 所有权。

### 2.5 部署方案（复用 example.com 服务器）

参考文档：`本地运维笔记（未随仓库提供）`

已知环境：

- 轻量云服务器 **2 核 2G**，Linux，域名 `example.com` 已备案；
- 现有博客：系统 Nginx 1.24 + certbot（Let's Encrypt）+ PM2 7（fork 单实例）+ Next.js + Prisma + SQLite(WAL)；
- 线上博客目录 `/srv/agent-blog`，端口 3000；安全组只开 80/443/22；SQLite 不对外；
- 2G 机器约束：`next build` 必须用 webpack + 1024MB 堆上限（`pnpm build:server`），不能用 Turbopack；构建前关 VSCode Remote、`vm.swappiness=100`；`max_memory_restart 512M`；构建前先 `pm2 stop`；
- 备份：cron 每日 `sqlite3 .backup`，保留 7 份；不要直接拷 `-wal`/`-shm`。

Demo 计划：

- 目录 `/srv/atoms-demo`；PM2 进程 `atoms-demo`，fork 单实例，端口 **3001**；
- 独立 SQLite 文件 `/srv/atoms-demo/prisma/prod.db`，不动博客库；
- 域名 `demo.example.com` → 同一服务器，`certbot --nginx -d demo.example.com`；
- Nginx 新增 vhost，反代 127.0.0.1:3001；如果做 SSE 需 `proxy_buffering off; proxy_read_timeout 300s;`——**建议优先用前端轮询 run 状态**，避免长连接与 Nginx 缓冲问题；
- 构建、部署流程复用博客文档中的顺序与注意事项（先迁移 → prisma generate → 停应用 → build → 启动）；
- 不做通配子域名，公开发布的站点地址为 `https://demo.example.com/p/{slug}`。

### 2.6 已识别的风险/注意事项

- 无注册 + 匿名 cookie：清 cookie 后找不到项目，写进 README 作为取舍；
- iframe sandbox 下不能 fetch 同源文件 → 预览 HTML 内嵌 `window.__FILES__` 从内存读，不 fetch；
- 生成代码运行在 iframe 中，需 `sandbox="allow-scripts allow-forms"`（后续评估是否加 `allow-same-origin`，不要轻易加，避免同源访问工作台接口）；
- React 目前走 esm.sh，后续部署建议把 React ESM 也自托管到 `vendor/`，避免评测网络访问 CDN 失败；
- Babel 已自托管在 `scaffold/vendor/babel.min.js`（7.26.4，2.9MB）；
- 模型 Key 只放服务器环境变量；模型失败降级模板；
- SQLite 单写者 + 2G 机器：别开长事务、避免高频逐步写；博客与 demo 不能同时 build。

---

## 3. 当前已完成的代码（仅 scaffold）

目录：

```
atom-demo/
  HANDOFF.md                      # 本文档
  scaffold/
    index.html                    # 固定脚手架（importmap + Babel + 内联加载器 + 错误层）
    build-preview.mjs             # 把 example 的文件注入 index.html，生成 preview.html
    preview.html                  # 生成的实验预览页（非模板）
    vendor/babel.min.js           # Babel Standalone 7.26.4（自托管）
    example/src/
      main.tsx                    # 入口，createRoot
      App.tsx                     # 使用 CSS Modules + 普通 CSS
      App.module.css
      styles.css
      components/index.ts         # barrel: export { FeatureCard } from "./FeatureCard.tsx"
      components/FeatureCard.tsx  # 使用全局 CSS 类
```

### 3.1 `scaffold/index.html` 已实现

- `importmap`：`react`、`react/jsx-runtime`、`react-dom`、`react-dom/client` → `https://esm.sh/...@18.3.1`；
- `window.__FILES__`（占位 `/*__FILES__*/{}`）+ `window.__ENTRY__`（占位 `/*__ENTRY__*/"src/main.tsx"`）；
- Babel preset：`react`（automatic runtime）+ `typescript`（`allExtensions: true, isTSX: true`）；
- 加载器：
  - 正则匹配 `from ...`、`import ...`、动态 `import()` 的相对路径；
  - 递归编译依赖，替换为 Blob URL，`import(entryBlobUrl)` 启动；
  - 解析支持显式后缀、`.tsx`/`.ts` 省略后缀、`/index.tsx`/`/index.ts`；
  - 循环依赖检测并报错；
  - 普通 `.css`：注入 `<style data-scaffold-css="path">`，返回 `export default <css字符串>` 模块；
  - `.module.css`：将类选择器重写为 `name_<hash>`，注入样式，返回类名映射对象；
  - 静态资源（svg/png 等）与非 CSS 预处理器导入报错；
  - 编译/运行时错误显示在错误层，并 `window.parent.postMessage({ source:"atoms-scaffold", type:"error", message }, "*")`；成功加载后发 `type:"ready"`；
  - 内存缓存已编译模块（按路径）。
- `scaffold/index.html` 通过相对路径 `./vendor/babel.min.js` 加载 Babel（可直接双击 `preview.html` 打开，也能在 HTTP 下运行）。

### 3.2 已验证行为（用 headless Chromium 实测）

- `preview.html` 多文件渲染成功（含 barrel 重导出、`import type` 擦除、CSS Modules）；
- 点击按钮计数 0 → 1，React 交互正常；
- body 背景 `rgb(250, 248, 243)`、卡片圆角 12px、按钮背景 `rgb(43, 42, 38)`，确认普通 CSS 与 CSS Modules 都生效；
- 页面注入两个 `<style data-scaffold-css>`（`src/App.module.css`、`src/styles.css`）；
- 错误场景（缺失模块）会显示错误层并给出可用文件列表；
- 无 console 错误。

### 3.3 复现验证

```bash
cd /path/to/Desktop/ForkDev/00-Note/28-面试/26-12/深度赋能/atom-demo/scaffold
node build-preview.mjs
python3 -m http.server 4173
# 浏览器打开 http://127.0.0.1:4173/preview.html
# 也可直接双击 preview.html
```

修改 `scaffold/example/src/*` 后重跑 `node build-preview.mjs` 再刷新。

`build-preview.mjs` 用 `import.meta.url` 定位脚本目录，可在任意 cwd 执行；参数可选：`node build-preview.mjs [exampleRoot] [outputFile]`。

---

## 4. 还没做的工作（后续步骤）

当前只有脚手架，**平台应用尚未创建**。建议按以下顺序推进：

1. **初始化平台项目**（Node/Next.js App Router + TypeScript + Prisma + SQLite），建议根目录 `atom-demo/`（如 Next 项目直接放根，`scaffold/` 保留或复制到 `public/scaffold/`；复制后注意 `./vendor/babel.min.js` 相对路径与预览路由）。
   - 路由规划：
     - `/` Home（输入框 + 项目列表）
     - `/project/[id]` 工作台：左侧聊天 / 活动步骤，右侧 Preview iframe；顶部 Versions / Publish
     - `/preview/[versionId]` 返回该版本渲染用的 HTML（注入 `window.__FILES__`；Babel 路径适配）
     - `/p/[slug]` 线上页面（读取 live 版本；unpublished 返回下线页）
     - API：projects、messages、versions、publish/unpublish、版本 head 切换、run 状态轮询
2. **数据层**：按 §2.4 建表/迁移；匿名 cookie session；项目按 session 过滤。
3. **生成链路**：LLM（OpenAI 兼容接口，env 配置）输出 `files` JSON；服务端校验契约（路径、后缀、入口、白名单、循环依赖）；失败重试一次；不可用时降级内置示例模板并标注；活动步骤与版本落库。
4. **预览与版本控制**：
   - Preview iframe 加载 `/preview/{id}`，桌面/移动端切换；
   - Versions 列表（版本号、名称、时间、父版本、current/live 标记）、历史版本预览、「基于此版本继续」、「发布此版本」；
   - 继续修改时以 `current_version_id` 为父生成新版本，旧版本保留。
5. **发布**：slug 生成（唯一）、Publish / Update / Unpublish；线上只读；无痕窗口验证。
6. **部署**：按 §2.5 上传到 example.com 服务器、配置 Nginx + certbot、PM2、环境变量、备份；公网链接验证。
7. **收尾**：错误态/空状态/加载态/重试；README（含 Non-goals、演示路径、验证步骤）；自托管 React ESM（可选但建议）；清理测试数据与临时文件。

---

## 5. 参考文档

- 服务器部署/运维：`本地运维笔记（未随仓库提供）`
- Atoms 帮助中心（已调研）：
  - 快速开始：https://help.atoms.dev/zh/articles/12129545-quick-start
  - 项目聊天：https://help.atoms.dev/zh/articles/12129550-project-chat
  - 输入聊天：https://help.atoms.dev/zh/articles/12129552-input-chat
  - 项目历史：https://help.atoms.dev/zh/articles/12129557-project-history
  - 发布：https://help.atoms.dev/zh/articles/12129577-publish-your-project
- 本次讨论中明确否决的方案：
  - 固定组件 Schema 渲染（表达力不足，像模板填空）；
  - 每生成一个站点单独 build/目录/进程（2C2G 不现实）；
  - 可视化元素编辑作为延展能力（已改为版本控制）。
