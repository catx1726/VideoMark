/**
 * 截图迁移：storage.local 内嵌 base64 → IndexedDB Blob
 *
 * 设计约束（Spec §4-C）：
 * - 自动静默迁移，用户零操作
 * - 幂等：版本标记完成后二次运行零写入
 * - 失败降级：单个标记迁移失败保留旧格式（下次重试），全部成功才落完成标记
 * - 可中断：MV3 service worker 随时休眠，函数无内部长循环状态依赖
 */

import { dataUrlToBlob } from './screenshotStore'

export type LegacyMarksRecord = Record<string, any[]>

export interface LegacyScreenshotMark {
  id: string
  url: string
}

const LEGACY_DATA_URL_PREFIX = 'data:'

/** 找出仍携带 base64 截图的未删除标记 */
export function findLegacyScreenshotMarks(marksByUrl: LegacyMarksRecord): LegacyScreenshotMark[] {
  const found: LegacyScreenshotMark[] = []
  for (const marks of Object.values(marksByUrl)) {
    for (const mark of marks) {
      if (mark?.deletedAt)
        continue
      if (typeof mark?.screenshot === 'string' && mark.screenshot.startsWith(LEGACY_DATA_URL_PREFIX))
        found.push({ id: mark.id, url: mark.url })
    }
  }
  return found
}

export interface MigrationDeps {
  putScreenshot: (id: string, blob: Blob) => Promise<void>
  isMigrationDone: () => Promise<boolean>
  markMigrationDone: () => Promise<void>
}

export interface MigrationResult {
  updated: LegacyMarksRecord
  migratedCount: number
  failedCount: number
  skipped: boolean
}

/**
 * 纯迁移核心：输入旧 marks 快照，返回迁移后的新记录。
 * - 标记级失败互不影响，失败标记原样保留（截图字段不动，等待下次重试）
 * - 全部成功才调用 markMigrationDone（部分失败时保持未完成，允许重试）
 */
export async function applyScreenshotMigration(
  marksByUrl: LegacyMarksRecord,
  deps: MigrationDeps,
): Promise<MigrationResult> {
  if (await deps.isMigrationDone()) {
    return { updated: marksByUrl, migratedCount: 0, failedCount: 0, skipped: true }
  }

  let migratedCount = 0
  let failedCount = 0
  const updated: LegacyMarksRecord = {}

  for (const [url, marks] of Object.entries(marksByUrl)) {
    updated[url] = []
    for (const mark of marks) {
      const isLegacy = !mark?.deletedAt
        && typeof mark?.screenshot === 'string'
        && mark.screenshot.startsWith(LEGACY_DATA_URL_PREFIX)

      if (!isLegacy) {
        updated[url].push(mark)
        continue
      }

      try {
        const blob = dataUrlToBlob(mark.screenshot)
        await deps.putScreenshot(mark.id, blob)
        migratedCount++
        updated[url].push({
          ...mark,
          screenshotId: mark.id,
          screenshot: undefined,
        })
      }
      catch {
        // 单标记失败：保留旧格式原样，不中断整体迁移
        failedCount++
        updated[url].push(mark)
      }
    }
  }

  if (failedCount === 0 && migratedCount > 0)
    await deps.markMigrationDone()

  return { updated, migratedCount, failedCount, skipped: false }
}
