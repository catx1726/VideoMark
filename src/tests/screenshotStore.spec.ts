// @vitest-environment node
// 存储层为环境无关逻辑：node 环境下原生 Blob 支持 arrayBuffer 且可被 structured-clone 正确保留，
// jsdom 的 Blob 原型经 fake-indexeddb 克隆后会退化为普通对象。
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  blobToDataUrl,
  collectRemovedScreenshotIds,
  dataUrlToBlob,
  getScreenshotBlob,
  hasScreenshot,
  putScreenshot,
  removeScreenshot,
  screenshotStoreEstimateUsage,
} from '../logic/screenshotStore'

// 1x1 红色像素 JPEG data URL（最小可解析样本）
const RED_PIXEL_DATA_URL
  = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwcJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPDs0NDX/wAALCAABAAEBAREA/8QAFAABAQAAAAAAAAAAAAAAAAAAAAn/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AJgA/9k='

async function untilClosed() {
  // fake-indexeddb 的删除操作是异步落库的，等待一个宏任务保证顺序
  await new Promise(resolve => setTimeout(resolve, 0))
}

describe('screenshotStore (AC-5: Blob 可存取删)', () => {
  beforeEach(async () => {
    await removeScreenshot('cleanup-all').catch(() => {})
  })

  it('should_put_and_get_blob_roundtrip', async () => {
    const blob = dataUrlToBlob(RED_PIXEL_DATA_URL)
    expect(blob).toBeInstanceOf(Blob)
    expect(blob.size).toBeGreaterThan(0)

    await putScreenshot('mark-1', blob)
    expect(await hasScreenshot('mark-1')).toBe(true)

    const restored = await getScreenshotBlob('mark-1')
    expect(restored).toBeInstanceOf(Blob)
    expect(restored!.size).toBe(blob.size)
  })

  it('should_return_undefined_when_getting_missing_screenshot', async () => {
    expect(await getScreenshotBlob('missing')).toBeUndefined()
    expect(await hasScreenshot('missing')).toBe(false)
  })

  it('should_remove_screenshot_and_report_missing_after', async () => {
    await putScreenshot('mark-2', dataUrlToBlob(RED_PIXEL_DATA_URL))
    expect(await hasScreenshot('mark-2')).toBe(true)

    await removeScreenshot('mark-2')
    await untilClosed()
    expect(await hasScreenshot('mark-2')).toBe(false)
    expect(await getScreenshotBlob('mark-2')).toBeUndefined()
  })

  it('should_estimate_usage_as_non_negative_number', async () => {
    await putScreenshot('mark-3', dataUrlToBlob(RED_PIXEL_DATA_URL))
    const usage = await screenshotStoreEstimateUsage()
    expect(usage).toBeGreaterThanOrEqual(0)
  })
})

describe('dataUrlToBlob / blobToDataUrl', () => {
  it('should_roundtrip_data_url_through_blob', async () => {
    const blob = dataUrlToBlob(RED_PIXEL_DATA_URL)
    const restoredUrl = await blobToDataUrl(blob)
    expect(restoredUrl).toBe(RED_PIXEL_DATA_URL)
  })

  it('should_reject_invalid_data_url', () => {
    expect(() => dataUrlToBlob('not-a-data-url')).toThrow()
  })
})

describe('collectRemovedScreenshotIds (AC-5: 防孤儿)', () => {
  const markA = { id: 'a', screenshotId: 'shot-a' }
  const markB = { id: 'b', screenshotId: 'shot-b' }
  const markPlain = { id: 'c' }

  it('should_return_ids_present_before_but_absent_after', () => {
    const before = { url1: [markA, markB], url2: [markPlain] }
    const after = { url1: [markB], url2: [markPlain] }
    expect(collectRemovedScreenshotIds(before, after)).toEqual(['shot-a'])
  })

  it('should_deduplicate_and_ignore_marks_without_screenshot_id', () => {
    const before = { url1: [markA, { id: 'd', screenshotId: 'shot-a' }] }
    const after = {}
    expect(collectRemovedScreenshotIds(before, after)).toEqual(['shot-a'])
  })

  it('should_return_empty_when_nothing_removed', () => {
    const before = { url1: [markA] }
    const after = { url1: [markA] }
    expect(collectRemovedScreenshotIds(before, after)).toEqual([])
  })
})
