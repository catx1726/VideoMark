import { describe, expect, it } from 'vitest'
import { buildShotCards, resolveMarkDomains } from '../logic/shotCard'
import type { Mark, Tag } from '../logic/storage'

// 层级 fixture：剪辑(dom-a) → 转场(cat-a) → 匹配剪辑(item-a1)；景别(dom-b) → 特写(item-b1)
const tagsMetadata: Record<string, Tag> = {
  'dom-a': { id: 'dom-a', name: '剪辑节奏', color: '#F59E0B', createdAt: 1 },
  'dom-b': { id: 'dom-b', name: '镜头景别', color: '#3B82F6', createdAt: 1 },
  'cat-a': { id: 'cat-a', name: '转场', color: '#F59E0B', parentId: 'dom-a', createdAt: 1 },
  'item-a1': { id: 'item-a1', name: '匹配剪辑', color: '#F59E0B', parentId: 'cat-a', createdAt: 1 },
  'item-a2': { id: 'item-a2', name: '跳切', color: '#F59E0B', parentId: 'cat-a', createdAt: 1 },
  'item-b1': { id: 'item-b1', name: '特写', color: '#3B82F6', parentId: 'dom-b', createdAt: 1 },
  'plain-tag': { id: 'plain-tag', name: '普通标签', color: '#999', createdAt: 1 },
}

let seq = 0
function makeMark(overrides: Partial<Mark> = {}): Mark {
  seq++
  return {
    id: `m${seq}`,
    url: 'https://video.example/watch/1',
    text: '00:00',
    note: '',
    color: '#F59E0B',
    createdAt: 1000 + seq,
    tags: ['inbox'],
    type: 'video',
    ...overrides,
  }
}

describe('resolveMarkDomains', () => {
  it('细目应沿 parentId 链回溯到域根', () => {
    const mark = makeMark({ tags: ['item-a1'] })
    expect(resolveMarkDomains(mark, tagsMetadata)).toEqual(['dom-a'])
  })

  it('多 tags 应汇总全部域并去重', () => {
    const mark = makeMark({ tags: ['item-a1', 'item-b1', 'item-a2'] })
    expect(resolveMarkDomains(mark, tagsMetadata)).toEqual(['dom-a', 'dom-b'])
  })

  it('无层级普通 tag 解析为自身根；metadata 缺失的 tag 返回空', () => {
    expect(resolveMarkDomains(makeMark({ tags: ['plain-tag'] }), tagsMetadata)).toEqual(['plain-tag'])
    expect(resolveMarkDomains(makeMark({ tags: ['inbox'] }), tagsMetadata)).toEqual([])
    expect(resolveMarkDomains(makeMark({ tags: ['ghost'] }), tagsMetadata)).toEqual([])
    expect(resolveMarkDomains(makeMark({ tags: [] }), tagsMetadata)).toEqual([])
  })
})

describe('buildShotCards', () => {
  it('单打点应成单元素卡', () => {
    const cards = buildShotCards([makeMark({ timestamp: 10 })], tagsMetadata)
    expect(cards).toHaveLength(1)
    expect(cards[0].marks).toHaveLength(1)
    expect(cards[0].startTime).toBe(10)
    expect(cards[0].endTime).toBe(10)
  })

  it('gap 内且共享域应自动合并', () => {
    const cards = buildShotCards([
      makeMark({ id: 'a', timestamp: 10, tags: ['item-a1'] }),
      makeMark({ id: 'b', timestamp: 13, tags: ['item-a2'] }),
    ], tagsMetadata)
    expect(cards).toHaveLength(1)
    expect(cards[0].marks.map(m => m.id)).toEqual(['a', 'b'])
    expect(cards[0].startTime).toBe(10)
    expect(cards[0].endTime).toBe(13)
    expect(cards[0].domains).toEqual(['dom-a'])
    expect(cards[0].items).toEqual(['item-a1', 'item-a2'])
  })

  it('gap 恰好等于阈值时不合并（差 < N 秒才合并）', () => {
    const cards = buildShotCards([
      makeMark({ id: 'a', timestamp: 10, tags: ['item-a1'] }),
      makeMark({ id: 'b', timestamp: 15, tags: ['item-a2'] }),
    ], tagsMetadata, { gapSeconds: 5 })
    expect(cards).toHaveLength(2)
  })

  it('无共享域时不合并（gap 内也不合并）', () => {
    const cards = buildShotCards([
      makeMark({ id: 'a', timestamp: 10, tags: ['item-a1'] }),
      makeMark({ id: 'b', timestamp: 12, tags: ['item-b1'] }),
    ], tagsMetadata)
    expect(cards).toHaveLength(2)
  })

  it('应链式贪心合并（卡尾与下一打点比较）', () => {
    const cards = buildShotCards([
      makeMark({ id: 'a', timestamp: 10, tags: ['item-a1'] }),
      makeMark({ id: 'b', timestamp: 14, tags: ['item-a2'] }),
      makeMark({ id: 'c', timestamp: 18, tags: ['item-a1'] }),
    ], tagsMetadata, { gapSeconds: 5 })
    expect(cards).toHaveLength(1)
    expect(cards[0].marks.map(m => m.id)).toEqual(['a', 'b', 'c'])
  })

  it('普通无层级 tag（inbox）不触发自动合并（存量行为零回归）', () => {
    const cards = buildShotCards([
      makeMark({ id: 'a', timestamp: 10, tags: ['inbox'] }),
      makeMark({ id: 'b', timestamp: 11, tags: ['inbox'] }),
    ], tagsMetadata)
    expect(cards).toHaveLength(2)
  })

  it('shotExcluded 打点不参与自动合并', () => {
    const cards = buildShotCards([
      makeMark({ id: 'a', timestamp: 10, tags: ['item-a1'] }),
      makeMark({ id: 'b', timestamp: 12, tags: ['item-a2'], shotExcluded: true }),
    ], tagsMetadata)
    expect(cards).toHaveLength(2)
  })

  it('直播打点不参与自动合并（自成卡）', () => {
    const cards = buildShotCards([
      makeMark({ id: 'a', timestamp: 10, tags: ['item-a1'] }),
      makeMark({ id: 'b', timestamp: 12, tags: ['item-a2'], isLive: true }),
    ], tagsMetadata)
    expect(cards).toHaveLength(2)
  })

  it('手动组强制合并（无视 gap/共享域/直播/excluded）', () => {
    const cards = buildShotCards([
      makeMark({ id: 'a', timestamp: 10, tags: ['item-a1'], shotGroupId: 'g1' }),
      makeMark({ id: 'b', timestamp: 60, tags: ['item-b1'], shotGroupId: 'g1', isLive: true, shotExcluded: true }),
    ], tagsMetadata)
    expect(cards).toHaveLength(1)
    expect(cards[0].marks.map(m => m.id)).toEqual(['a', 'b'])
  })

  it('手动组与自动合并互斥（组内打点不再进自动卡）', () => {
    const cards = buildShotCards([
      makeMark({ id: 'a', timestamp: 10, tags: ['item-a1'], shotGroupId: 'g1' }),
      makeMark({ id: 'b', timestamp: 12, tags: ['item-a2'], shotGroupId: 'g1' }),
      makeMark({ id: 'c', timestamp: 13, tags: ['item-a1'] }),
    ], tagsMetadata)
    expect(cards).toHaveLength(2)
    const manual = cards.find(c => c.marks.some(m => m.id === 'a'))
    expect(manual?.marks.map(m => m.id)).toEqual(['a', 'b'])
  })

  it('跨 URL 天然隔离（同时间邻近不同 URL 不合并）', () => {
    const cards = buildShotCards([
      makeMark({ id: 'a', timestamp: 10, tags: ['item-a1'], url: 'https://x.com/v1' }),
      makeMark({ id: 'b', timestamp: 11, tags: ['item-a2'], url: 'https://x.com/v2' }),
    ], tagsMetadata)
    expect(cards).toHaveLength(2)
  })

  it('无 timestamp 的标记自成卡且不参与自动合并', () => {
    const cards = buildShotCards([
      makeMark({ id: 'a', timestamp: 10, tags: ['item-a1'] }),
      makeMark({ id: 'b', type: 'text', tags: ['item-a1'] }),
    ], tagsMetadata)
    expect(cards).toHaveLength(2)
  })

  it('乱序入参应按 timestamp 排序后再合并，输出按 startTime 升序', () => {
    const cards = buildShotCards([
      makeMark({ id: 'late', timestamp: 30, tags: ['item-b1'] }),
      makeMark({ id: 'mid', timestamp: 14, tags: ['item-a1'] }),
      makeMark({ id: 'early', timestamp: 10, tags: ['item-a2'] }),
    ], tagsMetadata)
    expect(cards.map(c => c.startTime)).toEqual([10, 30])
    const first = cards[0]
    expect(first.marks.map(m => m.id)).toEqual(['early', 'mid'])
  })

  it('deletedAt 标记应被过滤', () => {
    const cards = buildShotCards([
      makeMark({ id: 'a', timestamp: 10, tags: ['item-a1'], deletedAt: 200 }),
      makeMark({ id: 'b', timestamp: 12, tags: ['item-a2'] }),
    ], tagsMetadata)
    expect(cards).toHaveLength(1)
    expect(cards[0].marks.map(m => m.id)).toEqual(['b'])
  })

  it('卡汇总字段：screenshotId 取首个可用、notes 聚合非空备注', () => {
    const cards = buildShotCards([
      makeMark({ id: 'a', timestamp: 10, tags: ['item-a1'], note: '第一个镜头' }),
      makeMark({ id: 'b', timestamp: 12, tags: ['item-a2'], screenshotId: 'shot-b' }),
      makeMark({ id: 'c', timestamp: 14, tags: ['item-a1'], screenshotId: 'shot-c', note: '第三个镜头' }),
    ], tagsMetadata)
    expect(cards).toHaveLength(1)
    expect(cards[0].screenshotId).toBe('shot-b')
    expect(cards[0].notes).toEqual(['第一个镜头', '第三个镜头'])
    expect(cards[0].id).toBe('shot-a')
  })
})
