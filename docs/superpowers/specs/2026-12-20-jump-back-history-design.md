# Spec: 跳转历史回退——视频语义（currentTime 栈）

**日期**: 2026-12-20
**状态**: 已批准（Driver 2026-12-20 授权免审批直通；移植母库 PR #90 `f60bc9b` 并做视频语义改造）
**来源需求**: NIT_ROADMAP §3/母库 PR #90；视频标记跳转后无法回到跳转前播放位置
**生命周期**: 标准生命周期（新模块，~9 文件）

## Goal

用户点击侧边栏视频标记跳转播放位置后，可一键回到跳转前时间点；多级栈支持逐级回退，便于在多条标记间来回跳转比对镜头。

## Approach（母库方案 → 视频适配）

| 维度 | 母库（文本高亮） | 本仓库适配（视频） |
| :--- | :--- | :--- |
| 捕获 | `scrollToMark` 前 capture window/祖先滚动位置 | `goto-video-mark` 处理器内 `gotoVideoTimestamp` seek 成功前 capture `video.currentTime` |
| 恢复 | 弹栈 scrollTo | 弹栈 `video.currentTime = t` + 尝试恢复播放 |
| 栈内容 | `{x, y, ancestors[]}` 元素引用 | `{ currentTime: number }` 纯数值（无 DOM 引用，天然免疫 SPA 复用问题） |
| 持久化 | 内存态，页签生命周期 | 相同（播放位置无法脱离页面存在） |
| 直播 | N/A | 不入栈（直播无固定时间轴，seek 无意义，与现有直播禁跳语义一致） |

## 协议与接线

- content script：`videoJumpHistory.ts`（纯逻辑栈管理器，上限 50）+ `index.ts` 注册 `video-jump-back` / `get-video-jump-depth`；`goto-video-mark` 返回值追加 `depth`（侧边栏借此无竞态刷新按钮）
- sidepanel：`useJumpBack.ts`（depth 镜像 + jumpBack + refreshDepth，含 tabs.onActivated 刷新）+ `SidepanelHeader` 返回按钮（深度 0 禁用）+ `Sidepanel.vue` 接线（goto 后 refreshDepth）
- 直播 guard：goto 处理器对 `isLive` 直接返回 `success: false`（不 capture 不 seek），栈深度不变

## Boundaries

- 仅同页签 `goto-video-mark` 路径入栈；跨页新建标签的跳转不入栈（与母库 hash 定位不入栈决策一致）
- 「返回」本身不入栈；返回后再次点击标记形成新栈层
- 栈上限 50 层，超出丢弃最底层
- 页面刷新清空栈（content script 生命周期）

## 验收标准

| AC | 描述 |
| :--- | :--- |
| AC-1 | 栈管理器 push/pop/depth 语义正确，上限 50 裁剪最底层，空栈 pop 返回 undefined |
| AC-2 | goto 成功后 depth 返回给侧边栏；jump-back 弹栈并返回新深度 |
| AC-3 | 直播跳转不入栈、深度不变、按钮保持禁用 |
| AC-4 | 返回按钮深度 0 禁用、>0 可点；标签页激活切换时刷新深度 |
| AC-5 | 全测试套件无新增失败；tsc/build 通过 |
