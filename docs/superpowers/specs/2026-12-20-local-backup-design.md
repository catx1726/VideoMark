# Spec: 本地备份/导入——含 IndexedDB 截图（zip 格式）

**日期**: 2026-12-20
**状态**: 已批准（Driver 2026-12-20 授权免审批直通；移植母库 PR #88 并扩展截图）
**来源需求**: NIT_ROADMAP §3（本地优先缺本地可备份）；截图入 IDB 后备份必须包含图片
**生命周期**: 标准生命周期（新模块 + UI，~7 文件）

## Goal

Options 提供「备份与恢复」区：一键导出全量数据（marks + tags + settings + IndexedDB 截图）为单个 zip 文件；导入校验后合并落库（不丢现有数据），截图还原进 IDB。

## 格式（videomark-backup v1）

```
videomark-backup-YYYYMMDD-HHmmss.zip
├── backup.json        # { format: 'videomark-backup', version: 1, exportedAt, data: { marks, tags, settings } }
└── screenshots/
    └── <markId>.<jpg|webp|png|bin>
```

- 导出范围不含 syncConfig / GitHub Token（安全边界，与母库一致）
- 旧格式 base64 截图（`mark.screenshot`）原样随 marks 入 backup.json——导入后由既有迁移逻辑收敛进 IDB
- settings 整体替换（缺省字段由 defaultSettings 补齐）；marks/tags 复用 `sync.ts` 的 mergeMarks/mergeTags（时间戳新者胜，不丢现有数据）

## Approach

- **纯逻辑** `src/logic/backup.ts`：port 母库 12 测（format 改 videomark-backup）+ 新增 zip 扩展：
  - `screenshotExtension(mime)` / `mimeFromExtension(ext)` 双向映射（jpeg→jpg）
  - `collectScreenshotIds(marks)` 去重收集
  - `buildZipEntries(backup, screenshots)` / `parseBackupZip(entries)`（fflate sync API，entry 为 Uint8Array）
- **Options 接线**：
  - 导出：等 dataReady → 收集 marks/tags/settings + 按 screenshotId 读 IDB Blob → `zipSync` → 下载
  - 导入：file input → `unzipSync` → 校验（BackupParseError 4 类）→ 统计确认弹窗 → applyBackup 落库 → screenshots 逐个 `putScreenshot` → 成功反馈
  - alert 模态扩展「确认/取消」双按钮模式（导入需确认，消灭裸 confirm 的 roadmap 欠账之一）
- **nav**：navItems 增 `{ id: 'backup', label: '备份与恢复' }`（置于 GitHub 同步后）

## Boundaries

- 不做增量备份/自动定时备份（YAGNI）
- zip 内 screenshot 文件名不做目录遍历防御（markId 由本扩展生成、格式受控；导入侧仅接受 `screenshots/<id>.<ext>` 平层文件，深层路径忽略）
- 导入冲突语义 = mergeMarks（同 id 时间戳新者胜），不做逐条选择

## 验收标准

| AC | 描述 |
| :--- | :--- |
| AC-1 | buildBackup/parseBackupFile 往返一致；非法 JSON/format/version/data 分别抛 BackupParseError 4 类 |
| AC-2 | applyBackup 合并不丢现有数据（mergeMarks/mergeTags 语义）；restoredSettings 缺省补齐且值类型同构 |
| AC-3 | zip 往返：buildZipEntries → parseBackupZip 还原 backup + 截图字节/ mime |
| AC-4 | collectScreenshotIds 去重且跳过 legacy dataURL 与 tombstone |
| AC-5 | 导入需确认弹窗；导出文件名含日期秒级；全测试套件无新增失败 |
