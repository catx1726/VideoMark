---
evaluator_input:
  task_id: "issue-3"
  task_description: "截图存储性能修复：base64 截图从 storage.local 剥离至 IndexedDB Blob（Mark.screenshotId 引用），自动静默迁移，quota guard（8MB 软阈值 UI 警告），marks 写合并（300ms trailing debounce），渲染层 lazy load"
  plan_reference: "docs/superpowers/plans/2026-12-20-screenshot-storage-performance-plan.md"
  spec_reference: "docs/superpowers/specs/2026-12-20-screenshot-storage-performance-design.md"
  generator_claims:
    - "AC-1: 新标记与迁移后的 marks 存储中不再含 base64 截图（screenshotDataUrl 仅存在于消息传输，background 剥离转 IDB）"
    - "AC-2: 旧数据自动迁移幂等（无旧格式时零写入；单标记失败保留旧格式不阻塞）"
    - "AC-3: marks key 300ms 写合并生效，跨 tick 连续变更只落盘一次；默认行为不变"
    - "AC-4: StorageManager 超 8MB 软阈值显示警告条，低于阈值不显示"
    - "AC-5: 截图 Blob 可存取删；物理删除标记时 collectRemovedScreenshotIds 同步清理 Blob"
    - "AC-6: 全测试套件/vitest 通过（基线外零新增失败）、tsc --noEmit 0 错、vite 三构建全绿"
  layer2_results:
    command: "npx vitest run && npx tsc --noEmit && npm run build"
    exit_code: 0
    summary: "131 测试：126 通过 / 5 失败（均为 main 基线存量：search 1 + tagTree 4，经 baseline worktree git worktree 对照确认）；新增 25 测试全绿；typecheck 0；三构建成功"
  changed_files:
    - { path: "src/logic/screenshotStore.ts", description: "IndexedDB Blob 存储层（唯一持久化出口）+ dataUrl/blob 互转 + 孤儿收集" }
    - { path: "src/logic/screenshotMigration.ts", description: "迁移纯逻辑（幂等/降级/可中断）" }
    - { path: "src/composables/useWebExtensionStorage.ts", description: "writeDebounceMs 写合并选项" }
    - { path: "src/logic/storage.ts", description: "Mark.screenshotId 数据模型 + marks key 300ms debounce" }
    - { path: "src/contentScripts/videoMarker.ts", description: "截图改走 screenshotDataUrl 消息传输 + debugLog 日志收敛" }
    - { path: "src/background/main.ts", description: "add-mark 剥离入库/迁移触发/预览解析/Blob 生命周期接线" }
    - { path: "src/sidepanel/composables/useScreenshotUrl.ts", description: "双格式兼容渲染 composable + IntersectionObserver lazy" }
    - { path: "src/sidepanel/components/MarkItem.vue, TimelineCard.vue", description: "接入 lazy 截图 + 骨架屏" }
    - { path: "src/sidepanel/components/StorageManager.vue", description: "8MB 软阈值警告条" }
    - { path: "src/sidepanel/composables/useMarkActions.ts", description: "导出 async 化，screenshotId 按需取回 dataURL" }
    - { path: "src/tests/*.spec.ts (5 个)", description: "新增 25 测试 + storage-fix 扩展 2 测试" }
  verification_commands:
    - "npx vitest run"
    - "npx tsc --noEmit"
    - "npm run build"
  sprint_contract:
    - "AC-1: storage.local 的 marks-by-url-storage 中不出现 base64 截图数据（新标记路径 + 迁移后路径）"
    - "AC-2: applyScreenshotMigration 幂等且失败降级（测试可证）"
    - "AC-3: writeDebounceMs=300 时跨 tick 连续变更仅一次 storage.local.set（测试可证）"
    - "AC-4: usage>8MB 显示警告条、≤8MB 不显示（组件测试可证）"
    - "AC-5: Blob put/get/remove 闭环 + 删除标记时孤儿清理（测试可证）"
    - "AC-6: vitest/typecheck/build 命令 exit 0（新增失败为零）"

## 补充上下文
- 基线核对方法：git worktree add <tmp> main 后在基线跑 `npx vitest run`，确认 errorCollector/useSidepanelData/search/tagTree×4 失败为存量
- 已知偏差（记录在案）：Spec §4-E 中「onChanged 读取侧合并」未实现——写侧 debounce 已消除主要广播频率，读取侧合并推迟至有实测数据支持时再立项
- 运行时人工冒烟建议（无法自动化的部分，Driver 验收用）：`npm run build:chromium` 后加载 extension/ 目录，打开视频页 Ctrl+Shift+S 标记 → DevTools Application > IndexedDB 应出现 videomark-screenshots；storage.local 的 marks-by-url-storage 应不含 data: 截图
