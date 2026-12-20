import { describe, expect, it, vi } from 'vitest'
import {
  type LegacyMarksRecord,
  applyScreenshotMigration,
  findLegacyScreenshotMarks,
} from '../logic/screenshotMigration'

const RED_PIXEL_DATA_URL
  = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwcJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPDs0NDX/wAALCAABAAEBAREA/8QAFAABAQAAAAAAAAAAAAAAAAAAAAn/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AJgA/9k='

function legacyMark(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    url: 'https://example.com/video',
    text: '12:34',
    note: '',
    color: '#F59E0B',
    createdAt: 1,
    screenshot: RED_PIXEL_DATA_URL,
    ...overrides,
  }
}

function createDeps() {
  const putCalls: Array<{ id: string, size: number }> = []
  return {
    putCalls,
    deps: {
      putScreenshot: vi.fn(async (id: string, blob: Blob) => {
        putCalls.push({ id, size: blob.size })
      }),
      isMigrationDone: vi.fn(async () => false),
      markMigrationDone: vi.fn(async () => {}),
    },
  }
}

describe('findLegacyScreenshotMarks (AC-1: 识别旧格式)', () => {
  it('should_find_marks_with_base64_screenshot', () => {
    const marks: LegacyMarksRecord = {
      u1: [legacyMark('a'), { ...legacyMark('b'), screenshot: undefined, screenshotId: 'shot-b' }],
      u2: [legacyMark('c')],
    }
    const found = findLegacyScreenshotMarks(marks)
    expect(found.map(m => m.id).sort()).toEqual(['a', 'c'])
  })

  it('should_ignore_non_data_urls_and_deleted_marks', () => {
    const marks: LegacyMarksRecord = {
      u1: [
        { ...legacyMark('x'), screenshot: 'https://cdn.example.com/img.jpg' },
        { ...legacyMark('del'), deletedAt: 123 },
      ],
    }
    expect(findLegacyScreenshotMarks(marks)).toEqual([])
  })
})

describe('applyScreenshotMigration (AC-2: 迁移 + 幂等)', () => {
  it('should_move_base64_to_blob_and_set_screenshot_id', async () => {
    const { deps, putCalls } = createDeps()
    const marks: LegacyMarksRecord = { u1: [legacyMark('a')] }

    const result = await applyScreenshotMigration(marks, deps)

    expect(result.migratedCount).toBe(1)
    expect(result.failedCount).toBe(0)
    expect(putCalls).toHaveLength(1)
    expect(putCalls[0].id).toBe('a')
    expect(putCalls[0].size).toBeGreaterThan(0)

    const migratedMark = result.updated.u1[0]
    expect(migratedMark.screenshotId).toBe('a')
    expect(migratedMark.screenshot).toBeUndefined()
  })

  it('should_skip_everything_when_migration_flag_is_done', async () => {
    const { deps } = createDeps()
    deps.isMigrationDone.mockResolvedValue(true)
    const marks: LegacyMarksRecord = { u1: [legacyMark('a')] }

    const result = await applyScreenshotMigration(marks, deps)

    expect(result.skipped).toBe(true)
    expect(result.migratedCount).toBe(0)
    expect(result.updated).toBe(marks)
    expect(deps.putScreenshot).not.toHaveBeenCalled()
  })

  it('should_keep_mark_unchanged_when_blob_put_fails', async () => {
    const { deps } = createDeps()
    deps.putScreenshot.mockRejectedValue(new Error('IDB unavailable'))
    const original = legacyMark('a')
    const marks: LegacyMarksRecord = { u1: [original] }

    const result = await applyScreenshotMigration(marks, deps)

    expect(result.migratedCount).toBe(0)
    expect(result.failedCount).toBe(1)
    // 失败的标记保留旧格式原样（下次迁移重试），不抛出
    expect(result.updated.u1[0].screenshot).toBe(RED_PIXEL_DATA_URL)
    expect(result.updated.u1[0].screenshotId).toBeUndefined()
  })

  it('should_not_write_flag_when_migration_still_has_failures', async () => {
    const { deps } = createDeps()
    deps.putScreenshot.mockRejectedValue(new Error('IDB unavailable'))

    await applyScreenshotMigration({ u1: [legacyMark('a')] }, deps)

    expect(deps.markMigrationDone).not.toHaveBeenCalled()
  })
})
