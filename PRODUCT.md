<!-- impeccable:product-schema 1 -->

# Product

## Platform

web

## Stack

Next.js App Router + TypeScript + Prisma + SQLite（沿用 `docs/项目架构.md` 已定方案）。

## Users

需要在浏览器中通过自然语言描述直接生成 Web 应用并发布访问的普通用户；面试笔试场景下由评审者按演示路径体验。

## Product Purpose

把一句话需求变成可预览、可迭代、可发布的多文件 React 应用。成功标准：用户输入需求后看到 Agent 活动步骤、生成版本与实时预览，并可发布到公开链接。

## Positioning

生成物是运行时编译的多文件 TSX（`src/**`），由固定脚手架在浏览器内编译；平台不做每站点独立构建或部署。

## Operating Context

无注册、单用户：不区分访客，所有项目共享；首页左侧列出全部项目，点击进入工作台；单工作区；核心流程 Home → 工作台 → 预览 → 版本 → 发布。

## Capabilities and Constraints

- P0：生成项目、活动步骤落库、版本保存与预览、对话迭代、Publish/Update/Unpublish、SQLite 持久化。
- P1：版本控制（不可变版本、父版本分支、历史版本预览与发布）。
- 约束：单用户无隔离；2 核 2G 部署环境；模型不可用时降级模板。
- 当前阶段：M1–M5 已完成并部署上线，核心链路（首页 → 工作台 → 版本 → 发布 → 公开页）可用；无登录、单用户（本文件描述整体产品，视觉见 DESIGN.md，交付状态见 README.md）。

## Brand Commitments

中文界面；浅暖灰底、克制的深色正文与单一深色主操作，参照用户提供的 Atoms 首页布局（居中问候语 + 大输入卡片 + 底部发现栏）。

## Evidence on Hand

无真实用户/数据素材；在线 Demo 可用（链接见笔试提交文档）；验证以手工端到端为主，暂无自动化测试与 CI。

## Product Principles

1. 输入框是页面唯一主角，其他控件退居次级。
2. 诚实呈现状态：未接入的能力明确提示，不伪造结果。
3. 中文界面与中文文案，术语与 `docs/index.md` 一致。
4. 空状态也给出下一步动作（示例提示词、模板入口）。
