/**
 * 本地备份/导入纯逻辑（zip 格式，含 IndexedDB 截图）
 * Spec: docs/superpowers/specs/2026-12-20-local-backup-design.md
 *
 * 导出范围：marks + tags + settings（不含 syncConfig / GitHub Token）+ IDB 截图 Blob。
 * 导入语义：marks/tags 复用 sync.ts 的 merge（时间戳新者胜，不丢现有数据）；
 * settings 整体替换（旧备份缺新字段由默认值补齐）；截图还原进 IndexedDB。
 *
 * zip 结构：
 * ├── backup.json      # BackupFile
 * └── screenshots/<markId>.<jpg|webp|png|bin>
 */

import { strFromU8, strToU8 } from 'fflate'
import { defaultSettings } from './settings'
import { mergeMarks, mergeTags } from './sync'

import type { Mark, Tag } from './storage'

export const BACKUP_FORMAT = 'videomark-backup'
export const BACKUP_VERSION = 1
export const SCREENSHOT_DIR = 'screenshots'

export interface BackupData {
  marks: Record<string, Mark[]>
  tags: Record<string, Tag>
  settings: Record<string, unknown>
}

export interface BackupFile {
  format: typeof BACKUP_FORMAT
  version: number
  exportedAt: number
  data: BackupData
}

/** 校验失败分类；上层按 kind 映射提示文案（保持本模块零 i18n 依赖） */
export type BackupErrorKind = 'json' | 'format' | 'version' | 'data'

export class BackupParseError extends Error {
  readonly kind: BackupErrorKind
  constructor(kind: BackupErrorKind, message: string) {
    super(message)
    this.name = 'BackupParseError'
    this.kind = kind
  }
}

export function buildBackup(
  marks: Record<string, Mark[]>,
  tags: Record<string, Tag>,
  settings: Record<string, unknown>,
): BackupFile {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: Date.now(),
    data: { marks, tags, settings },
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  // 排除数组与 null：数组形状的 marks/tags/settings 应走 data 校验失败而非伪装通过
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function parseBackupFile(text: string): BackupFile {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  }
  catch {
    throw new BackupParseError('json', 'File is not valid JSON')
  }
  if (!isPlainObject(parsed) || parsed.format !== BACKUP_FORMAT)
    throw new BackupParseError('format', 'Not a VideoMark backup file')
  const { version, data } = parsed as Partial<BackupFile>
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1 || version > BACKUP_VERSION)
    throw new BackupParseError('version', 'Unsupported backup version')
  if (!isPlainObject(data) || !isPlainObject(data.marks) || !isPlainObject(data.tags) || !isPlainObject(data.settings))
    throw new BackupParseError('data', 'Backup data incomplete')
  for (const list of Object.values(data.marks as Record<string, unknown>)) {
    if (!Array.isArray(list))
      throw new BackupParseError('data', 'marks values must be arrays')
  }
  return parsed as unknown as BackupFile
}

export function applyBackup(
  localMarks: Record<string, Mark[]>,
  localTags: Record<string, Tag>,
  backup: BackupFile,
): { marks: Record<string, Mark[]>, tags: Record<string, Tag> } {
  return {
    marks: mergeMarks(localMarks, backup.data.marks),
    tags: mergeTags(localTags, backup.data.tags),
  }
}

export function restoredSettings(backup: BackupFile): typeof defaultSettings {
  return { ...defaultSettings, ...backup.data.settings } as typeof defaultSettings
}

export function countBackupStats(backup: BackupFile): { marks: number, tags: number } {
  const marks = Object.values(backup.data.marks)
    .reduce((sum, list) => sum + (Array.isArray(list) ? list.length : 0), 0)
  return { marks, tags: Object.keys(backup.data.tags).length }
}

// --- 截图 zip 扩展 ---

export interface BackupScreenshotFile {
  markId: string
  bytes: Uint8Array
  mime: string
}

const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/png': 'png',
}
const MIME_BY_EXT: Record<string, string> = Object.fromEntries(
  Object.entries(EXT_BY_MIME).map(([mime, ext]) => [ext, mime]),
)

export function screenshotExtension(mime: string): string {
  return EXT_BY_MIME[mime] ?? 'bin'
}

export function mimeFromExtension(ext: string): string {
  return MIME_BY_EXT[ext] ?? 'application/octet-stream'
}

/** 收集 marks 中引用的截图 ID（去重；跳过 legacy base64 与 tombstone） */
export function collectScreenshotIds(marksByUrl: Record<string, Mark[]>): string[] {
  const ids = new Set<string>()
  for (const marks of Object.values(marksByUrl)) {
    for (const mark of marks) {
      if (mark?.deletedAt)
        continue
      if (typeof mark?.screenshotId === 'string' && mark.screenshotId)
        ids.add(mark.screenshotId)
    }
  }
  return [...ids]
}

/** 组装 zip entry 表：backup.json + screenshots/ 平层文件 */
export function buildZipEntries(
  backup: BackupFile,
  screenshots: BackupScreenshotFile[],
): Record<string, Uint8Array> {
  const entries: Record<string, Uint8Array> = {
    'backup.json': strToU8(JSON.stringify(backup)),
  }
  for (const shot of screenshots) {
    entries[`${SCREENSHOT_DIR}/${shot.markId}.${screenshotExtension(shot.mime)}`] = shot.bytes
  }
  return entries
}

/** 解压后总字节上限（zip-bomb 防御第二道闸：解压产物超限直接拒绝处理）。输入文件体积由 UI 层先行限制 */
export const MAX_UNCOMPRESSED_BYTES = 300 * 1024 * 1024

/**
 * 过滤出合并后 marks 实际引用的截图（孤儿防护：zip 内无主截图不入 IDB）
 */
export function filterReferencedScreenshots(
  screenshots: BackupScreenshotFile[],
  mergedMarks: Record<string, Mark[]>,
): BackupScreenshotFile[] {
  const referencedIds = new Set<string>()
  for (const marks of Object.values(mergedMarks)) {
    for (const mark of marks) {
      if (typeof mark?.screenshotId === 'string' && mark.screenshotId)
        referencedIds.add(mark.screenshotId)
    }
  }
  return screenshots.filter(shot => referencedIds.has(shot.markId))
}

/** 解析 zip entry 表：仅接受 screenshots/ 平层文件，深层路径与陌生文件忽略；解压总量超限抛 data 错误 */
export function parseBackupZip(
  entries: Record<string, Uint8Array>,
): { backup: BackupFile, screenshots: BackupScreenshotFile[] } {
  const totalBytes = Object.values(entries).reduce((sum, bytes) => sum + bytes.length, 0)
  if (totalBytes > MAX_UNCOMPRESSED_BYTES)
    throw new BackupParseError('data', `Backup exceeds uncompressed size limit (${MAX_UNCOMPRESSED_BYTES} bytes)`)

  const backupJson = entries['backup.json']
  if (!backupJson)
    throw new BackupParseError('format', 'backup.json missing from zip')

  const backup = parseBackupFile(strFromU8(backupJson))

  const screenshots: BackupScreenshotFile[] = []
  const prefix = `${SCREENSHOT_DIR}/`
  for (const [path, bytes] of Object.entries(entries)) {
    if (!path.startsWith(prefix) || path === prefix)
      continue
    const rest = path.slice(prefix.length)
    // 平层防御：rest 不允许再含路径分隔符
    const dotIdx = rest.lastIndexOf('.')
    if (dotIdx <= 0 || rest.includes('/'))
      continue
    const markId = rest.slice(0, dotIdx)
    const ext = rest.slice(dotIdx + 1)
    screenshots.push({ markId, bytes, mime: mimeFromExtension(ext) })
  }
  return { backup, screenshots }
}
