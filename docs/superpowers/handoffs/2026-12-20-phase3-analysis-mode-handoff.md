# Handoff: Phase 3《电影艺术》拆解模式（建议新会话以此接续）

**日期**: 2026-12-20
**状态**: 待启动（Driver 已口头认可方向，Spec 未写）
**前置状态**: Phase 1/2 全部合入 main（PR #4~#10），基线 170 测（165 过/5 存量失败）
**来源需求**: Driver 读《电影艺术（插图第8版）形式与风格》后认为现工具太简单——「主要用来给视频、直播打标签，做到拆解视频」

## 目标（本会话已与 Driver 对齐的方向）

把「时间点收藏夹」升级为「视频拆解工具」：以 Bordwell《电影艺术》框架为分析维度模板，支持播放中快速多维打标、事后按域聚合为镜头卡。

## 本会话已确认的设计决策（Spec 可直接引用）

1. **三层维度结构**：`域 → 类别 → 细目`（如 剪辑 → 转场 → 匹配剪辑），数据模型 `Tag` 加 `parentId?: string`；`Mark.tags: string[]` 已天然支持一个镜头挂多维（特写+慢推+无声并存——电影分析本质）
2. **克制模板**：默认只放 4 域精简版——剪辑节奏 / 镜头景别 / 声音转折 / 叙事节点；完整「电影学院版」（场面调度/摄影/剪辑/声音/叙事全树，源自《电影艺术》第三部分章节结构）做成**可导入模板 JSON**
3. **Analysis Mode（核心交互）**：播放中快捷键呼出维度选择器，选中即打点；事后侧边栏按「域 → 类别」聚合，同一 timestamp 邻近的多维标签自动合并为「镜头卡」
4. **不打断观看**：沿用既有静默打点心智（Ctrl/Cmd+Shift+S），拆解打标是增量维度选择，不强制弹窗

## 新会话启动步骤（标准生命周期）

1. `bash scripts/context-guard.sh` + 读本 handoff + 读 `docs/NIT_ROADMAP.md` §3 相关条目
2. brainstorming：**先问 Driver 三个决策点**（见下），然后写 Spec（`docs/superpowers/specs/2026-12-20-analysis-mode-design.md`）
3. Issue → 分支 → Plan → TDD（纯逻辑先行：模板 JSON schema + tagTree 层级聚合 + 镜头卡合并算法）
4. 三层验证 + PR

## 待 Driver 决策的三个点（brainstorming 必问）

| # | 决策点 | 候选 |
|---|--------|------|
| 1 | 维度选择器形态 | A. 底部快捷键环形/条形选择器（数字键 1-9 二级） B. 侧边栏常驻拆解面板（点选打标） C. 两者都要 |
| 2 | 镜头卡聚合规则 | A. 相邻 timestamp 差 < N 秒且共享 ≥1 域 → 合并 B. 手动「合并为镜头」操作 C. A+B |
| 3 | 模板管理位置 | A. Options 内置模板切换 + JSON 导入导出 B. 仅内置精简版（模板功能后置） |

## 相关代码地图（已勘察）

| 关注点 | 位置 |
|--------|------|
| Tag 数据模型 | `src/logic/storage.ts:8-20`（`Tag` 接口，加 `parentId` 处） |
| 聚合树 | `src/logic/tagTree.ts`（`buildTagTree`，镜头卡聚合可在此扩展或新建 `analysisTree.ts`） |
| 标记创建流 | `src/contentScripts/videoMarker.ts`（`createVideoMark` / `saveVideoMark`；Analysis Mode 选择器在此挂） |
| UI 浮层先例 | `src/contentScripts/uiManager.ts`（Shadow 容器 + createApp 三视图模式：NotePopup/ScreenshotPreview/CoachTip——选择器为第四视图） |
| 侧边栏渲染 | `src/sidepanel/components/TagFolder.vue` + `TimelineCard.vue`（镜头卡 UI 改造点） |
| 快捷键 | `src/manifest.ts:55-68`（commands 需新增 analysis-mode 命令）+ `background/main.ts` 命令转发 |
| i18n | 本仓 UI 硬编码中文（仅 Options 帮助区有 i18n）——跟随现状 |

## 纯逻辑 TDD 切入点（新会话直接开写）

- `analysisTemplate.spec.ts`：模板 JSON schema 校验（域/类别/细目三层的形状、parentId 自动生成、去重）
- `shotCard.spec.ts`：镜头卡合并算法（timestamp 邻近 + 共享域规则、跨 URL 隔离）
- `tagTree.spec.ts` 扩展：层级域在聚合树中的展开（parentId 递归）

## 注意事项（新会话必读）

1. **pre-commit lint-staged 会因改动文件的存量 lint 债务阻塞**——动文件前先 `npx eslint <file>` 预检；存量债务约 953 处（main），未触碰文件不要顺手修
2. **存量测试失败基线**：search×1 + tagTree×4（`Invalid URL: url-1`），与本任务无关，勿误判为新引入
3. 测试组件/存储需 mock `webextension-polyfill`（命名+默认双导出，参考 `src/tests/coachTipComponent.spec.ts` 的 vi.hoisted 模式）
4. IDB 只能在扩展上下文读写（content script 的 IDB 属页面 origin）——若选择器需存图，走 background 消息
5. 上游母库又新增 de-ai-copy-check / promo-video-recording 等 skills——发布运营资产，与本任务无关，勿移植

## 验证基线命令

```bash
npx vitest run        # 预期 5 存量失败之外全绿
npx tsc --noEmit      # 0 错
npm run build         # 三构建绿
```
