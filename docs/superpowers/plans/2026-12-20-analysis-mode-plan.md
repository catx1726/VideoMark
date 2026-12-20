# Plan: Phase 3《电影艺术》拆解模式 Analysis Mode（Issue #11）

**Spec**: docs/superpowers/specs/2026-12-20-analysis-mode-design.md
**分支**: issue-11

## Task 1: analysisTemplate 纯逻辑（TDD）
- 红：`src/tests/analysisTemplate.spec.ts`——validateTemplate（三层形状/必填/id 唯一/细目非空/非法 JSON）、normalizeTemplate（id 生成/parentId 展开/去重）、内置 lite/cinema 模板自校验
- 绿：`src/logic/analysisTemplate.ts`（类型 + 校验 + 归一化）+ `src/logic/analysisTemplates.ts`（内置 lite/cinema 数据）
- 验证: `npx vitest run src/tests/analysisTemplate.spec.ts`

## Task 2: shotCard 合并算法（TDD）
- 红：`src/tests/shotCard.spec.ts`——自动合并（gap 边界 N 秒不合并/共享域/无共享域不合并）、手动组优先、shotExcluded 排除、单打点成卡、乱序入参、直播隔离、跨 URL 隔离
- 绿：`src/logic/shotCard.ts`（buildShotCards 纯函数）
- 验证: `npx vitest run src/tests/shotCard.spec.ts`

## Task 3: storage/tagTree 扩展
- `storage.ts`：Tag.parentId、Mark.shotGroupId/shotExcluded、analysisTemplate storage（useWebExtensionStorage 新 key）
- `tagTree.ts`：getAncestorChain（parentId 祖先链回溯纯函数）+ spec 扩展（存量 4 失败为基线）
- settings.ts：shotCardGapSeconds 默认 5
- 验证: `npx vitest run src/tests/tagTree.spec.ts && npx tsc --noEmit`

## Task 4: 命令接线（manifest/background/content）
- `manifest.ts` commands 新增 `analysis-mode`（Ctrl+Shift+D）
- `background/main.ts` onCommand 转发
- `contentScripts/index.ts` onMessage toggle
- `videoMarker.ts`：createVideoMark 接受 options.tags；新增 saveAnalysisMark（静默打标，跳过弹窗）
- 验证: `npx tsc --noEmit`

## Task 5: 选择器视图
- `views/AnalysisSelector.vue`（Shadow 视图：域一级数字键 → 细目二级数字键、Esc 关闭、打标 toast 反馈、模板从 storage 读取）
- `uiManager.ts`：show/hideAnalysisSelector（第五容器）
- 验证: `npm run build`

## Task 6: 侧边栏镜头卡
- `shotCard` 聚合接入 PageSection/TimelineView 渲染层
- `ShotCard.vue`（时间范围 + 首截图 + 细目 chips + 聚合备注）+ 手动合并/拆出/解散操作接线
- TagFolder parentId 层级缩进树（子桶随父折叠）
- 验证: `npm run build`

## Task 7: Options 模板管理
- 新分区：模板切换 + 树形预览 + JSON 导入导出（validateTemplate 校验）+ shotCardGapSeconds 阈值
- 验证: `npm run build`

## Task 8: 验证闭环
- `npx vitest run`（5 存量失败之外全绿）/ `npx tsc --noEmit` / `npx eslint`（改动文件）/ `npm run build` → commit → PR
