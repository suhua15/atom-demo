# 项目文档

Atoms 复刻 Demo：**深度赋能**（Atoms 平台团队）笔试项目——通过对话生成可预览、可发布 Web 应用的 AI Agent 平台 Demo。核心链路：描述 → 检查 → 修改 → 测试 → 发布 → 验证 → 更新。

笔试硬性要求：真实交互、数据持久化、覆盖核心流程与至少一个延展能力、提供在线访问链接、功能实际可用而非 PoC、无需注册。

## 文档索引

| 文档 | 内容 |
|---|---|
| [项目架构](./项目架构.md) | 产品范围、生成物形态、代码契约、数据模型、路由与部署方案、风险 |
| 本文档 | 当前进度、本地预览、后续步骤、参考资料 |

## 当前进度

仅完成**预览脚手架**，平台应用尚未创建。

```
atom-demo/
  docs/
    index.md                      # 本文档
    项目架构.md                    # 方案与架构细节
  example/src/                    # 示例业务代码（多文件 TSX + CSS Modules + barrel）
  scaffold/
    index.html                    # 固定脚手架（importmap + Babel + 内联加载器 + 错误层）
    build-preview.mjs             # 注入 example/src 生成 preview.html；导出 buildPreview()
    dev.mjs                       # 本地预览服务：监听重建 + 150ms 防抖 + SSE 刷新 + 占端口强杀
    preview.html                  # 生成物（勿手改）
    vendor/babel.min.js           # Babel Standalone 7.26.4（自托管）
```

已完成并验证：

- `scaffold/index.html`：`__FILES__`/`__ENTRY__` 占位、Babel 编译、相对 import 递归转 Blob URL、`.tsx/.ts/.css/.module.css`、循环依赖检测、错误层 + `postMessage`（`error`/`ready`）。
- headless Chromium 实测：多文件渲染、barrel 重导出、`import type` 擦除、CSS Modules 与普通 CSS 生效、按钮计数交互、缺失模块错误层、无 console 错误。
- `dev.mjs`：改 `example/src/**` 触发防抖重建 + SSE 刷新；端口占用自动 SIGKILL 后启动。

## 本地预览

```bash
cd scaffold
node dev.mjs        # http://127.0.0.1:4173/preview.html（改 example/src 自动刷新）
```

- 监听 `../example/src/**` 与 `index.html`；变化后 **150ms 防抖**（`DEBOUNCE_MS` 可调）重建 `preview.html`，经 SSE `/__dev-events` 通知浏览器整页刷新；
- 仅监听 127.0.0.1；HTML 响应内联注入自动刷新脚本，磁盘上的 `preview.html` 保持纯净；
- 端口被占用时用 `lsof` 找到监听进程并 SIGKILL 后启动（仅限本机开发）；
- 构建失败只打日志，不向客户端发刷新；
- 端口 `node dev.mjs [port]` 或 `PORT` 覆盖；
- 手工重建：`node build-preview.mjs [exampleRoot] [outputFile]`，可直接双击生成的 `scaffold/preview.html` 打开。

## 后续步骤

1. **初始化平台项目**（Next.js App Router + TypeScript + Prisma + SQLite 放根目录；`scaffold/` 复制到 `public/scaffold/` 或由路由读取，注意 `./vendor/babel.min.js` 相对路径）。
2. **数据层**：按架构文档 §4 建表/迁移；匿名 cookie session；项目按 session 过滤。
3. **生成链路**：OpenAI 兼容 LLM 输出 `files` JSON；服务端校验契约；失败重试一次；不可用时降级内置示例模板并标注；步骤与版本落库。
4. **预览与版本控制**：`/preview/{versionId}`、Versions 列表（父版本/current/live 标记）、历史预览、基于此版本继续、发布指定版本。
5. **发布**：slug 生成、Publish/Update/Unpublish、线上只读、无痕验证。
6. **部署**：`/srv/atoms-demo`、PM2 `atoms-demo`、端口 3001、Nginx + certbot `demo.example.com`、环境变量、备份。
7. **收尾**：错误/空/加载态与重试；README（Non-goals、演示路径、验证步骤）；自托管 React ESM；清理测试数据与临时文件。

## 参考资料

- 服务器部署/运维：`本地运维笔记（未随仓库提供）`
- Atoms 帮助中心：
  - 快速开始：https://help.atoms.dev/zh/articles/12129545-quick-start
  - 项目聊天：https://help.atoms.dev/zh/articles/12129550-project-chat
  - 输入聊天：https://help.atoms.dev/zh/articles/12129552-input-chat
  - 项目历史：https://help.atoms.dev/zh/articles/12129557-project-history
  - 发布：https://help.atoms.dev/zh/articles/12129577-publish-your-project
