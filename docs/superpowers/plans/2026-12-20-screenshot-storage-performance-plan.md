# Plan: 截图存储性能修复（Issue #3）

**Spec**: `docs/superpowers/specs/2026-12-20-screenshot-storage-performance-design.md`
**分支**: `issue-screenshot-performance`
**关键架构约束**: content script 的 IndexedDB 属于页面 origin（非扩展），因此 **IDB 读写只发生在 background（service worker）与 sidepanel/options（扩展页面）**；content script 仅通过消息间接访问。

## Task 1: screenshotStore 纯逻辑层（TDD）
- 新建 `src/tests/screenshotStore.spec.ts`（红）：put/get/has/remove/estimateUsage、dataUrlToBlob（手工 atob 解析，不依赖 fetch/FileReader）、blobToDataUrl（arrayBuffer+btoa，兼容 MV3 service worker 无 FileReader）、collectRemovedScreenshotIds(before, after)
- 实现 `src/logic/screenshotStore.ts`（绿）：DB `videomark-screenshots` / store `screenshots` / key = markId
- 验证: `npx vitest run src/tests/screenshotStore.spec.ts`

## Task 2: 迁移纯逻辑（TDD）
- 新建 `src/tests/screenshotMigration.spec.ts`（红）：findLegacyScreenshots 识别 `data:` 前缀；runMigration 幂等（版本标记 `screenshot-migration-v1`，二次运行零写入）；迁移失败不抛出（降级保留原样）
- 实现 `src/logic/screenshotMigration.ts`（绿）
- 验证: `npx vitest run src/tests/screenshotMigration.spec.ts`

## Task 3: 写合并（TDD，扩展 storage-fix.spec）
- `useWebExtensionStorage` 新增 `writeDebounceMs` 选项（默认 0 不改变现行为），基于 `debounceFilter`；连续 3 次编辑仅 1 次 `storage.local.set`
- 验证: `npx vitest run src/tests/storage-fix.spec.ts`

## Task 4: 写入路径接线
- `src/logic/storage.ts`：`Mark.screenshotId?: string` + `screenshot` 标记 deprecated；marks key 传 `writeDebounceMs: 300`
- `src/contentScripts/videoMarker.ts`：`createVideoMark` 截图放临时字段 `screenshotDataUrl`（仅消息传输，不落库）
- `src/background/main.ts`：`add-mark` 剥离 `screenshotDataUrl` → IDB put → `screenshotId`（IDB 失败降级无截图）
- 验证: `npx vitest run && npx tsc --noEmit`

## Task 5: 迁移 + Blob 生命周期接线（background）
- `main.ts`：`ensureReady` 后 + 每次 pull 成功后跑 `runScreenshotMigration`
- `purgeTombstones` / `cleanup-old-marks` / `cleanup-useless-marks`：用 `collectRemovedScreenshotIds` 同步删除孤儿 Blob
- `show-screenshot-preview`：mark 只有 `screenshotId` 时 background 解析 dataURL 再转发（content script 端零改动）
- 验证: typecheck + 现有测试全绿

## Task 6: 渲染层 useScreenshotUrl（S2）
- 新建 `src/sidepanel/composables/useScreenshotUrl.ts`：兼容 `screenshot`（dataURL 直用）与 `screenshotId`（IDB → objectURL，dispose revoke）；`useIntersectionObserver` 进入视口才拉取
- `MarkItem.vue` / `TimelineCard.vue` 接入
- 验证: typecheck + `npx vitest run`

## Task 7: quota guard + 导出（S3）
- `config.ts`：`STORAGE_SOFT_LIMIT_BYTES = 8MB`
- `useStorageMonitor`：`isQuotaWarning` computed；`StorageManager.vue` 警告条（复用现有 props/emits 风格，文案硬编码中文与现有一致）
- `useMarkActions.formatVideoMark/exportToMarkdown`：async 化，`screenshotId` → IDB 取 dataURL 内嵌导出
- 验证: `npm run lint && npm run typecheck && npm test`

## Task 8: 三层验证 + 闭环
- Layer 1: lint 0 errors；Layer 2: 全测试套件 + typecheck exit 0；Layer 3: meta-runtime-evaluator（构建产物冒烟）
- 提交（Conventional Commits）+ ops_changelog 登记 + PR
