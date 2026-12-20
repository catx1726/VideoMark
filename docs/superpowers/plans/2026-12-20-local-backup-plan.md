# Plan: 本地备份/导入含截图（zip）

**Spec**: docs/superpowers/specs/2026-12-20-local-backup-design.md
**分支**: issue-local-backup

## Task 1: backup 纯逻辑（TDD）
- 红：`src/tests/backup.spec.ts`（port 母库 12 测 + zip 扩展 4 组新测）
- 绿：`src/logic/backup.ts`（fflate strToU8/strFromU8）
- 验证: `npx vitest run src/tests/backup.spec.ts`

## Task 2: Options 接线
- alert 模态加确认模式（onConfirm/取消按钮）
- 「备份与恢复」section（导出/导入按钮 + 隐性 file input）+ navItems
- 导出：marks/tags/settings + IDB 截图收集 → zipSync 下载；导入：unzipSync → 校验 → 确认 → 落库 + putScreenshot
- 验证: `npm run build` + `npx tsc --noEmit`

## Task 3: 验证闭环
- 全套件/lint/build → commit → PR → merge
