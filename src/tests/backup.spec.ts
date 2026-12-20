import { beforeEach, describe, expect, it, vi } from 'vitest'
import { unzipSync, zipSync } from 'fflate'

import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  type BackupFile,
  BackupParseError,
  MAX_UNCOMPRESSED_BYTES,
  applyBackup,
  buildBackup,
  buildZipEntries,
  collectScreenshotIds,
  countBackupStats,
  filterReferencedScreenshots,
  mimeFromExtension,
  parseBackupFile,
  parseBackupZip,
  restoredSettings,
  screenshotExtension,
} from '../logic/backup'
import { defaultSettings } from '../logic/settings'

// backup → sync → webextension-polyfill 顶层加载在非扩展环境抛错，与被测纯逻辑无关，mock 之
vi.mock('webextension-polyfill', () => ({
  default: {
    storage: {
      local: { get: vi.fn(), set: vi.fn(), remove: vi.fn() },
      onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
    },
  },
  storage: {
    local: { get: vi.fn(), set: vi.fn(), remove: vi.fn() },
    onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
  },
}))

function makeMark(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    url: `https://example.com/${id}`,
    text: `mark-${id}`,
    note: '',
    color: '#F59E0B',
    createdAt: 1000,
    ...overrides,
  }
}

function makeBackup(): BackupFile {
  return buildBackup(
    { 'https://a.com': [makeMark('m1'), makeMark('m2')] },
    { 'tag-1': { id: 'tag-1', name: '镜头', color: '#000', createdAt: 1 } },
    { ...defaultSettings, videoMarkColor: '#FF0000' },
  )
}

describe('backup 往返与校验（AC-1）', () => {
  it('should_roundtrip_through_json', () => {
    const backup = makeBackup()
    const parsed = parseBackupFile(JSON.stringify(backup))
    expect(parsed.format).toBe(BACKUP_FORMAT)
    expect(parsed.version).toBe(BACKUP_VERSION)
    expect(parsed.exportedAt).toBe(backup.exportedAt)
    expect(parsed.data.marks['https://a.com']).toHaveLength(2)
    expect(parsed.data.settings.videoMarkColor).toBe('#FF0000')
  })

  it('should_reject_invalid_json_with_kind_json', () => {
    expect(() => parseBackupFile('not json')).toThrow(BackupParseError)
    try {
      parseBackupFile('not json')
    }
    catch (err) {
      expect((err as BackupParseError).kind).toBe('json')
    }
  })

  it('should_reject_wrong_format_with_kind_format', () => {
    expect(() => parseBackupFile(JSON.stringify({ format: 'other-backup', version: 1, data: {} })))
      .toThrow(BackupParseError)
    try {
      parseBackupFile(JSON.stringify({ format: 'other-backup' }))
    }
    catch (err) {
      expect((err as BackupParseError).kind).toBe('format')
    }
  })

  it('should_reject_unsupported_version_with_kind_version', () => {
    const backup = makeBackup()
    const text = JSON.stringify({ ...backup, version: 99 })
    try {
      parseBackupFile(text)
      expect.unreachable()
    }
    catch (err) {
      expect((err as BackupParseError).kind).toBe('version')
    }
  })

  it('should_reject_incomplete_data_with_kind_data', () => {
    const backup = makeBackup()
    const text = JSON.stringify({ ...backup, data: { marks: 'no' } })
    try {
      parseBackupFile(text)
      expect.unreachable()
    }
    catch (err) {
      expect((err as BackupParseError).kind).toBe('data')
    }
  })

  it('should_reject_non_array_marks_values_with_kind_data', () => {
    const backup = makeBackup()
    const text = JSON.stringify({ ...backup, data: { ...backup.data, marks: { u: 'no' } } })
    expect(() => parseBackupFile(text)).toThrow(BackupParseError)
  })
})

describe('applyBackup 合并语义（AC-2）', () => {
  let localMarks: ReturnType<typeof buildBackup>['data']['marks']
  let localTags: ReturnType<typeof buildBackup>['data']['tags']

  beforeEach(() => {
    localMarks = { 'https://local.com': [makeMark('local-1')] }
    localTags = { 'tag-local': { id: 'tag-local', name: '本地', color: '#111', createdAt: 1 } }
  })

  it('should_merge_without_losing_existing_data', () => {
    const backup = makeBackup()
    const merged = applyBackup(localMarks, localTags, backup)
    expect(merged.marks['https://local.com']).toHaveLength(1)
    expect(merged.marks['https://a.com']).toHaveLength(2)
    expect(merged.tags['tag-local']).toBeDefined()
    expect(merged.tags['tag-1']).toBeDefined()
  })

  it('should_prefer_newer_timestamp_on_conflict', () => {
    const older = makeMark('same-id', { createdAt: 100 })
    const newer = makeMark('same-id', { createdAt: 200 })
    const merged = applyBackup(
      { u: [older] },
      {},
      buildBackup({ u: [newer] }, {}, { ...defaultSettings }),
    )
    // mergeMarks 语义：同 url 同 id 时间戳新者胜
    const conflict = merged.marks.u.find(m => m.id === 'same-id')
    expect(conflict?.createdAt).toBe(200)
  })

  it('should_fill_missing_settings_with_defaults', () => {
    const backup = buildBackup({}, {}, { videoMarkColor: '#123456' })
    const restored = restoredSettings(backup)
    expect(restored.videoMarkColor).toBe('#123456')
    expect(restored.screenshotQuality).toBe(defaultSettings.screenshotQuality)
    // 值类型同构：非同构字段回退默认
    expect(typeof restored.screenshotWidth).toBe('number')
  })

  it('should_count_stats', () => {
    const backup = makeBackup()
    const stats = countBackupStats(backup)
    expect(stats.marks).toBe(2)
    expect(stats.tags).toBe(1)
  })
})

describe('zip 往返（AC-3）', () => {
  it('should_roundtrip_backup_and_screenshots_through_zip', () => {
    const backup = makeBackup()
    const entries = buildZipEntries(backup, [
      { markId: 'm1', bytes: new Uint8Array([1, 2, 3]), mime: 'image/jpeg' },
      { markId: 'm2', bytes: new Uint8Array([4, 5]), mime: 'image/webp' },
    ])

    const zipped = zipSync(entries)
    const unzipped = unzipSync(zipped)
    const { backup: parsed, screenshots } = parseBackupZip(unzipped)

    expect(parsed.format).toBe(BACKUP_FORMAT)
    expect(screenshots).toHaveLength(2)
    expect(Array.from(screenshots[0].bytes)).toEqual([1, 2, 3])
    expect(screenshots[0].mime).toBe('image/jpeg')
  })

  it('should_ignore_deep_paths_and_non_screenshot_files_in_zip', () => {
    const backup = makeBackup()
    const entries = buildZipEntries(backup, [])
    entries['screenshots/sub/evil.jpg'] = new Uint8Array([9])
    entries['evil.json'] = new Uint8Array([9])

    const unzipped = unzipSync(zipSync(entries))
    const { screenshots } = parseBackupZip(unzipped)
    expect(screenshots).toHaveLength(0)
  })

  it('should_throw_parse_error_when_backup_json_missing', () => {
    expect(() => parseBackupZip({ 'screenshots/m1.jpg': new Uint8Array([1]) })).toThrow(BackupParseError)
  })
})

describe('截图扩展映射与收集（AC-4）', () => {
  it('should_map_mime_and_extension_bidirectionally', () => {
    expect(screenshotExtension('image/jpeg')).toBe('jpg')
    expect(screenshotExtension('image/webp')).toBe('webp')
    expect(screenshotExtension('image/png')).toBe('png')
    expect(screenshotExtension('application/octet-stream')).toBe('bin')
    expect(mimeFromExtension('jpg')).toBe('image/jpeg')
    expect(mimeFromExtension('webp')).toBe('image/webp')
    expect(mimeFromExtension('png')).toBe('image/png')
    expect(mimeFromExtension('bin')).toBe('application/octet-stream')
  })

  it('should_collect_unique_screenshot_ids_skipping_legacy_and_tombstones', () => {
    const marks = {
      u1: [
        makeMark('a', { screenshotId: 'shot-a' }),
        makeMark('b', { screenshotId: 'shot-a' }),
        makeMark('legacy', { screenshot: 'data:image/jpeg;base64,xx' }),
        { ...makeMark('del', { screenshotId: 'shot-del' }), deletedAt: 123 },
      ],
    }
    expect(collectScreenshotIds(marks)).toEqual(['shot-a'])
  })
})

describe('备份加固（PR #6 评估器建议）', () => {
  it('should_reject_array_shaped_marks_with_kind_data', () => {
    const backup = makeBackup()
    const text = JSON.stringify({ ...backup, data: { ...backup.data, marks: ['not-object'] } })
    try {
      parseBackupFile(text)
      expect.unreachable()
    }
    catch (err) {
      expect((err as BackupParseError).kind).toBe('data')
    }
  })

  it('should_reject_zip_exceeding_uncompressed_limit', () => {
    const backup = makeBackup()
    const bigBytes = new Uint8Array(1024)
    const entries = buildZipEntries(backup, [])
    // 构造一个超限 entry（模拟 zip-bomb 解压产物），直接注入 entry 表
    entries['screenshots/bomb.bin'] = new Uint8Array(MAX_UNCOMPRESSED_BYTES + 1)
    void bigBytes
    expect(() => parseBackupZip(entries)).toThrow(BackupParseError)
  })

  it('should_filter_orphan_screenshots_not_referenced_by_merged_marks', () => {
    const marks = { u: [makeMark('a', { screenshotId: 'shot-a' })] }
    const screenshots = [
      { markId: 'shot-a', bytes: new Uint8Array([1]), mime: 'image/jpeg' },
      { markId: 'shot-orphan', bytes: new Uint8Array([2]), mime: 'image/jpeg' },
    ]
    const filtered = filterReferencedScreenshots(screenshots, marks)
    expect(filtered).toHaveLength(1)
    expect(filtered[0].markId).toBe('shot-a')
  })
})
