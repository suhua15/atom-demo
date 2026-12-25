# 项目文档

Atoms 复刻 Demo：**深度赋能**（Atoms 平台团队）笔试项目——通过对话生成可预览、可发布 Web 应用的 AI Agent 平台 Demo。核心链路：描述 → 检查 → 修改 → 测试 → 发布 → 验证 → 更新。

笔试硬性要求：真实交互、数据持久化、覆盖核心流程与至少一个延展能力、提供在线访问链接、功能实际可用而非 PoC、无需注册。

## 文档索引

| 文档 | 内容 |
|---|---|
| [项目架构](./项目架构.md) | 产品范围、生成物形态、代码契约、数据模型、路由与部署方案、风险 |
| [里程碑](./里程碑.md) | M1–M5 交付顺序、每个里程碑的范围与独立验收标准、agent 复用来源 |
| [部署](./部署.md) | 服务器现状、同步/备份/构建/重启/验证步骤、回滚 |
| 本文档 | 当前进度、本地预览、参考资料 |

## 当前进度

M1–M5 全部完成：真实 DeepSeek 生成、步骤流、契约校验、降级模板；版本历史面板、历史版本只读预览、切换当前版本/基于此版本继续生成分支（旧版本保留）；手动编辑代码草稿预览并保存为新版本；发布 / 更新线上 / 下线与公开只读页 `/p/{slug}`；生产部署与 HTTPS。最终状态、演示路径与取舍以根目录 [README](../README.md) 为准；更新/回滚步骤见 [部署](./部署.md)。

```
atom-demo/
  app/                          # Next.js App Router：首页与项目工作台、API 路由、预览与公开页
  lib/                          # Agent 循环 / 驱动 / 事件投影 / 契约校验 / 部署渲染
  prisma/                       # SQLite schema 与迁移
  public/vendor/                # 自托管 React ESM（sandbox 预览用，带 CORS）
  docs/
    index.md                    # 本文档
    项目架构.md                  # 方案与架构细节
    里程碑.md                    # M1–M5 交付与验收
    部署.md                      # 服务器现状与更新/回滚流程
  example/src/                  # 示例业务代码（多文件 TSX + CSS Modules + barrel）
  scaffold/
    index.html                  # 固定脚手架（importmap + Babel + 内联加载器 + 错误层）
    build-preview.mjs           # 注入 example/src 生成 preview.html；导出 buildPreview()
    dev.mjs                     # 本地预览服务：监听重建 + 150ms 防抖 + SSE 刷新 + 占端口强杀
    preview.html                # 生成物（勿手改）
    vendor/babel.min.js         # Babel Standalone 7.26.4（自托管）
```

已完成并验证：

- 首页工作台与项目工作台：`pnpm typecheck`、`pnpm build` 通过；对话/步骤/文件树/预览/版本/发布交互已实测。
- 生成链路：DeepSeek 增量文件工具、流式思考与正文、契约校验、重试与模板降级、取消与超时归档、思考过长保护；生成中实时文件快照。
- 版本与发布：不可变版本、历史预览、切换当前版本、分支生成、手动编辑草稿保存、相对父版本的 diff 对比（`lib/version-diff.ts`）；发布 / 更新线上 / 下线与 `/p/{slug}` 公开页。
- `scaffold/index.html`：`__FILES__`/`__ENTRY__` 占位、Babel 编译、相对 import 递归转 Blob URL、`.tsx/.ts/.css/.module.css`、循环依赖检测、错误层 + `postMessage`（`error`/`ready`）；React 与 Babel 均自托管，`sandbox` iframe 下可用。
- `dev.mjs`：改 `example/src/**` 触发防抖重建 + SSE 刷新；端口占用自动 SIGKILL 后启动（仅本地开发工具）。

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

## 后续扩展

见 README「继续投入时间的扩展与优先级」与 [里程碑](./里程碑.md)（M1–M5 均已交付）。

## 参考资料

- Atoms 帮助中心：
  - 快速开始：https://help.atoms.dev/zh/articles/12129545-quick-start
  - 项目聊天：https://help.atoms.dev/zh/articles/12129550-project-chat
  - 输入聊天：https://help.atoms.dev/zh/articles/12129552-input-chat
  - 项目历史：https://help.atoms.dev/zh/articles/12129557-project-history
  - 发布：https://help.atoms.dev/zh/articles/12129577-publish-your-project
