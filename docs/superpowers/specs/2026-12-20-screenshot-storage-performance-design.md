# Spec: 截图存储性能修复（IndexedDB Blob 剥离 + quota guard + 写合并）

**日期**: 2026-12-20
**状态**: 待 Driver 确认
**来源需求**: Driver 反馈「截图过多导致插件非常卡顿」；commit `e525a45` 根因升级记录（P0）
**生命周期**: 标准生命周期（涉及数据模型与存储架构变更，预计 ~14 文件）

---

## 1. 背景与问题

所有截图以 base64 JPEG data URL 形式内嵌在 `Mark.screenshot` 字段，随 `marks-by-url-storage` **单一 key** 存入 `storage.local`。卡顿是一条四级放大链：

| 级别 | 问题 | 位置 |
| :--- | :--- | :--- |
| 1. 写放大 | `useWebExtensionStorage` 默认 `deep: true`——任何标记变更（哪怕改 note 一个字符）触发整个 marks 数据库全量 `JSON.stringify` + `storage.local.set`。100 张截图 × 30KB ≈ 3MB，每次按键全量写盘 | `src/composables/useWebExtensionStorage.ts:130` |
| 2. 广播风暴 | 每次写触发 `storage.onChanged`，所有 context（background + **每个注入 `<all_urls>` 的标签页** + sidepanel + options）各自全量 `JSON.parse` 几 MB JSON | `useWebExtensionStorage.ts:156`、`src/manifest.ts:45` |
| 3. 渲染放大 | sidepanel `watch([marksByUrl, tagsMetadata], { deep: true })` 全量重建 tagTree，Vue 深度响应式遍历所有含 base64 大字符串的对象 | `src/sidepanel/composables/useSidepanelData.ts:47` |
| 4. 同步阻塞 | `canvas.toDataURL` 在 content script 主线程同步执行，直播标记必截图 | `src/contentScripts/videoMarker.ts:346` |

**叠加缺陷（P0 级）**：`onError` 仅 `console.error`，`storage.local` 超配额（Firefox 上限 ~10MB / Chrome 无 `unlimitedStorage` 时的行为差异）时**静默丢数据**，用户无任何感知——Driver 已实际复现 >10MB 冻结。

## 2. 目标 / 非目标

**目标**
1. 截图从 `storage.local` 剥离到 **IndexedDB（Blob 存储）**，`Mark` 只存 `screenshotId` 引用
2. 存量旧数据**自动静默迁移**（首次启动检测 base64 → 搬 IDB → 置空 → 一次性写回，带迁移版本标记防重跑）
3. quota guard：写入前体积估算，超阈值 UI 明确警告 + 清理入口，消灭静默失败
4. 写合并：marks 存储增加 debounce/trailing flush，连续编辑（note 输入等）只落盘一次
5. 渲染层：缩略图按需加载（IntersectionObserver lazy load），objectURL 卸载时 revoke
6. Gist 同步自然剥离截图（marks 不再含 base64，sync.ts 无需结构改动）

**非目标（YAGNI / 另行立项）**
- ❌ 虚拟滚动、热力图、片段合并等渲染层深度改造（Phase 3 拆解模式一并考虑）
- ❌ `toDataURL` 移入 OffscreenCanvas worker（当前量级下收益边际，先观测）
- ❌ 本地备份/导入包含 IDB 截图——备份尚未移植（Phase 2 立项时明确「备份必须含截图」）
- ❌ 不改截图捕获参数（尺寸/质量策略保持现状）

## 3. 决策点（已确认，2026-12-20 Driver）

| 决策 | 选择 | 论据 |
| :--- | :--- | :--- |
| 范围 | **P0+P1 一起做**：IndexedDB 剥离 + quota guard + 写合并/防抖 + 渲染 lazy load | 一次解决写放大/广播风暴主链路，避免二次返工 |
| 存量迁移 | **自动静默迁移** | 首启检测即搬，用户零操作；带版本标记幂等 |
| Gist 同步 | **截图不进 Gist**，只同步 marks 结构化数据 | Gist 不适合大量图片（1MB/文件限制）；截图仅存本地 IndexedDB |

## 4. 实施方案（按模块）

### A. IndexedDB 存储层（新模块）
- 新建 `src/logic/screenshotStore.ts`：`put(id, blob)` / `get(id)` / `remove(id)` / `has(id)` / `estimateUsage()`
- DB 名 `videomark-screenshots`，object store `screenshots`，key = markId
- 提供 `dataUrlToBlob(dataUrl)` 工具（迁移用）；所有 extension context 均可访问 IndexedDB
- 纯逻辑 + fake-indexeddb 测试（`src/tests/screenshotStore.spec.ts`）

### B. 写入路径改造
- `Mark` 接口（`src/logic/storage.ts`）：新增 `screenshotId?: string`；`screenshot?: string` 标记 `@deprecated`（迁移后置空，读取路径兼容两种格式）
- `createVideoMark`（`videoMarker.ts`）：`captureScreenshot` 产出 dataURL → `dataUrlToBlob` → IDB put → mark 载 `screenshotId`；IDB 写失败时降级为无截图标记（不阻塞标记主流程）

### C. 自动静默迁移
- 新建 `src/logic/screenshotMigration.ts`（纯逻辑可测）：`findLegacyScreenshots(marksByUrl)` 返回待迁移清单；`runMigration()` 执行搬移 + 置空 + 版本标记（storage key `screenshot-migration-v1-done`）
- 触发点：background `main.ts` 启动时（MV3 service worker 唤醒即跑，幂等）

### D. 渲染层读取
- 新建 `src/sidepanel/composables/useScreenshotUrl.ts`：传入 `mark.screenshot ?? mark.screenshotId`，统一返回展示 URL（dataURL 直接用；IDB 引用 → `createObjectURL`，`onScopeDispose` revoke）
- `MarkItem.vue:156-160`、`TimelineCard.vue:152`、`ScreenshotPreview.vue`：`<img>` 接入 lazy load（IntersectionObserver，进入视口才拉 IDB）
- `MarkItem.vue` 点击放大预览改走同一 composable

### E. quota guard + 写合并
- `useWebExtensionStorage`：新增 `debounce` 选项（ms，默认 0 保持现行为；marks key 设 ~300ms trailing）——写合并解决写放大；`onChanged` 读取侧同样合并（同一 tick 多次变更只 parse 一次）
- quota guard：`storage.local.getBytesInUse()`（或 JSON 长度估算兜底）超阈值（常量 8MB，预留 Firefox 10MB 上限余量）→ 通过 `onError` 链路上报 → StorageManager 组件显示警告条 + 一键清理入口（按视频批量删截图）
- 导出 Markdown（`useMarkActions.ts:198-199`）：截图改从 IDB 读取转临时 dataURL（导出即用即弃）或导出为伴随文件，Driver 验收时确认（默认前者）

## 5. 验收标准（→ TDD 测试映射）

| AC | 描述 | 测试 |
| :--- | :--- | :--- |
| AC-1 | marks 存储中不再含 base64 截图（新标记 + 迁移后） | `screenshotStore.spec` + `screenshotMigration.spec` |
| AC-2 | 旧数据首启自动迁移，幂等（二次启动零写入），失败不阻塞启动 | `screenshotMigration.spec` |
| AC-3 | 300ms 内连续 N 次 note 编辑仅产生 1 次 `storage.local.set` | `storage-fix.spec` 扩展 |
| AC-4 | 超阈值写入触发 UI 警告（非静默），阈值内无警告 | `useStorageMonitor.spec` 扩展 |
| AC-5 | 截图 Blob 可存取删，删除标记时同步删 Blob（防孤儿） | `screenshotStore.spec` |
| AC-6 | 现有测试套件全绿（`pnpm test`），`pnpm lint` + `pnpm typecheck` 0 errors | CI |

**风险**：MV3 service worker 随时休眠——迁移必须幂等可中断；`createObjectURL` 泄漏需在 dispose 严格 revoke；Firefox IndexedDB 在 private browsing 受限——捕获路径已有 CORS 降级，补充降级为无截图即可。

## 6. 分期执行

| Sprint | 内容 | 文件数（约） |
| :--- | :--- | :--- |
| S1 | A + B + C（存储层、写入路径、迁移）+ 测试 | 7 |
| S2 | D（渲染读取 + lazy load）+ 测试 | 5 |
| S3 | E（quota guard + 写合并）+ i18n + 测试收尾 | 6 |
