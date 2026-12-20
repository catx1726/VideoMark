# Plan: 跳转历史回退——视频语义（Issue: jump-back）

**Spec**: docs/superpowers/specs/2026-12-20-jump-back-history-design.md
**分支**: issue-jump-back-history

## Task 1: VideoJumpHistoryManager 纯逻辑（TDD）
- 红：`src/tests/videoJumpHistory.spec.ts`——push/pop/depth、MAX_DEPTH 50 裁剪、空栈 pop undefined、clear
- 绿：`src/contentScripts/videoJumpHistory.ts`
- 验证: `npx vitest run src/tests/videoJumpHistory.spec.ts`

## Task 2: content script 接线
- `videoMarker.ts`：`captureVideoJumpPoint` + `jumpVideoBack()`（findActiveVideo → pop → seek → 恢复播放）；`gotoVideoTimestamp` seek 成功路径追加 capture
- `index.ts`：`goto-video-mark` 返回 `{ success, depth }`（直播 success:false 不入栈）；注册 `video-jump-back` / `get-video-jump-depth`
- 验证: `npx tsc --noEmit`

## Task 3: sidepanel 接线
- `useJumpBack.ts`（port 母库，video 消息名适配）+ `SidepanelHeader.vue` 返回按钮（props jumpDepth / emit jump-back，title「返回跳转前位置」）+ `Sidepanel.vue`（goto 后 refreshDepth + onActivated 已有挂载点接入）
- 验证: `npm run build`

## Task 4: 验证闭环
- 全测试套件 / tsc / lint（改动文件）/ 三构建 → commit → PR
