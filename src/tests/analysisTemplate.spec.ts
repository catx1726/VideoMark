import { describe, expect, it } from 'vitest'
import { BUILT_IN_CINEMA_TEMPLATE, BUILT_IN_LITE_TEMPLATE } from '../logic/analysisTemplates'
import { normalizeTemplate, validateTemplate } from '../logic/analysisTemplate'
import type { AnalysisTemplate } from '../logic/analysisTemplate'

const validTemplate: AnalysisTemplate = {
  id: 'test-tpl',
  name: '测试模板',
  version: 1,
  domains: [
    {
      id: 'dom-a',
      name: '剪辑节奏',
      color: '#F59E0B',
      categories: [
        { id: 'cat-a1', name: '转场', items: [{ id: 'item-a1', name: '匹配剪辑' }] },
        { name: '节奏', items: [{ name: '快切' }, { name: '长镜头' }] },
      ],
    },
    {
      name: '镜头景别',
      categories: [
        { name: '景别', items: [{ name: '特写' }] },
      ],
    },
  ],
}

describe('validateTemplate', () => {
  it('非对象输入应校验失败', () => {
    expect(validateTemplate(null).ok).toBe(false)
    expect(validateTemplate('str').ok).toBe(false)
    expect(validateTemplate(42).ok).toBe(false)
    expect(validateTemplate([]).ok).toBe(false)
  })

  it('缺少必填字段应校验失败', () => {
    expect(validateTemplate({ domains: [] }).ok).toBe(false)
    expect(validateTemplate({ id: 'x', domains: [] }).ok).toBe(false)
    expect(validateTemplate({ id: 'x', name: 'x' }).ok).toBe(false)
    expect(validateTemplate({ id: 'x', name: 'x', domains: [] }).ok).toBe(false)
  })

  it('空 name 或空白 name 应校验失败', () => {
    expect(validateTemplate({ id: 'x', name: '  ', domains: validTemplate.domains }).ok).toBe(false)
    expect(validateTemplate({ id: '', name: 'x', domains: validTemplate.domains }).ok).toBe(false)
  })

  it('域缺 categories 或空 categories 应校验失败', () => {
    const bad = { id: 'x', name: 'x', domains: [{ name: '域' }] }
    expect(validateTemplate(bad).ok).toBe(false)
    const empty = { id: 'x', name: 'x', domains: [{ name: '域', categories: [] }] }
    expect(validateTemplate(empty).ok).toBe(false)
  })

  it('类别缺 items 或空 items 应校验失败', () => {
    const bad = {
      id: 'x',
      name: 'x',
      domains: [{ name: '域', categories: [{ name: '类' }] }],
    }
    expect(validateTemplate(bad).ok).toBe(false)
    const empty = {
      id: 'x',
      name: 'x',
      domains: [{ name: '域', categories: [{ name: '类', items: [] }] }],
    }
    expect(validateTemplate(empty).ok).toBe(false)
  })

  it('细目缺 name 或空白 name 应校验失败', () => {
    const bad = {
      id: 'x',
      name: 'x',
      domains: [{ name: '域', categories: [{ name: '类', items: [{ name: '' }] }] }],
    }
    expect(validateTemplate(bad).ok).toBe(false)
  })

  it('显式 id 重复应校验失败（跨层检测）', () => {
    const dup = {
      id: 'x',
      name: 'x',
      domains: [
        { id: 'dup', name: '域A', categories: [{ id: 'c1', name: '类', items: [{ id: 'i1', name: '目' }] }] },
        { id: 'd2', name: '域B', categories: [{ id: 'dup', name: '类2', items: [{ id: 'i2', name: '目' }] }] },
      ],
    }
    expect(validateTemplate(dup).ok).toBe(false)
  })

  it('合法模板应通过并原样返回', () => {
    const result = validateTemplate(validTemplate)
    expect(result.ok).toBe(true)
    if (result.ok)
      expect(result.template).toEqual(validTemplate)
  })

  it('缺 id 的模板合法（id 在归一化阶段生成）', () => {
    const noIds = { name: 'x', domains: [{ name: '域', categories: [{ name: '类', items: [{ name: '目' }] }] }] }
    expect(validateTemplate(noIds).ok).toBe(true)
  })
})

describe('normalizeTemplate', () => {
  it('应为缺失 id 生成确定性 id（模板 id 作前缀）', () => {
    const noIds = { id: 'tpl', name: 'x', domains: [{ name: '域', categories: [{ name: '类', items: [{ name: '目' }] }] }] }
    const { template, tags } = normalizeTemplate(noIds)
    expect(template.domains[0].id).toBe('tpl-d0')
    expect(template.domains[0].categories[0].id).toBe('tpl-d0-c0')
    expect(template.domains[0].categories[0].items[0].id).toBe('tpl-d0-c0-i0')
    expect(tags['tpl-d0-c0-i0']).toBeDefined()
  })

  it('应保留已显式提供的 id', () => {
    const { template, tags } = normalizeTemplate(validTemplate)
    expect(template.domains[0].id).toBe('dom-a')
    expect(template.domains[0].categories[0].id).toBe('cat-a1')
    expect(template.domains[0].categories[0].items[0].id).toBe('item-a1')
    expect(tags['item-a1']).toBeDefined()
  })

  it('应展开 parentId 层级链（域无 parentId，类别指向域，细目指向类别）', () => {
    const { tags } = normalizeTemplate(validTemplate)
    expect(tags['dom-a'].parentId).toBeUndefined()
    expect(tags['cat-a1'].parentId).toBe('dom-a')
    expect(tags['item-a1'].parentId).toBe('cat-a1')
    // 未显式给 id 的第二类别也应生成并挂链
    const catId = tags['dom-a'].name === '剪辑节奏' ? Object.values(tags).find(t => t.parentId === 'dom-a' && t.name === '节奏')?.id : undefined
    expect(catId).toBeDefined()
    const itemId = Object.values(tags).find(t => t.parentId === catId)?.id
    expect(itemId).toBeDefined()
  })

  it('细目应继承域颜色', () => {
    const { tags } = normalizeTemplate(validTemplate)
    expect(tags['item-a1'].color).toBe('#F59E0B')
    expect(tags['dom-a'].color).toBe('#F59E0B')
  })

  it('tags 应扁平包含全部三层节点', () => {
    const { tags } = normalizeTemplate(validTemplate)
    // 2 域 + 3 类别 + 4 细目
    expect(Object.keys(tags)).toHaveLength(9)
  })

  it('同模板内生成 id 冲突时应自动改缀去重', () => {
    const colliding = {
      id: 'tpl',
      name: 'x',
      domains: [
        { id: 'tpl-d0', name: '域A', categories: [{ name: '类', items: [{ name: '目' }] }] },
        { name: '域B', categories: [{ name: '类2', items: [{ name: '目2' }] }] },
      ],
    }
    const { tags } = normalizeTemplate(colliding)
    const ids = Object.keys(tags)
    expect(new Set(ids).size).toBe(ids.length)
    expect(tags['tpl-d0']).toBeDefined()
    expect(ids).toContain('tpl-d1')
  })

  it('归一化产物所有 id 应全局唯一', () => {
    const { template, tags } = normalizeTemplate(BUILT_IN_CINEMA_TEMPLATE)
    const ids = [
      template.id,
      ...template.domains.map(d => d.id!),
      ...template.domains.flatMap(d => d.categories.map(c => c.id!)),
      ...template.domains.flatMap(d => d.categories.flatMap(c => c.items.map(i => i.id!))),
    ]
    expect(new Set(ids).size).toBe(ids.length)
    expect(Object.keys(tags).length).toBeGreaterThan(0)
  })
})

describe('内置模板', () => {
  it('lite 与 cinema 模板应通过 schema 自校验', () => {
    expect(validateTemplate(BUILT_IN_LITE_TEMPLATE).ok).toBe(true)
    expect(validateTemplate(BUILT_IN_CINEMA_TEMPLATE).ok).toBe(true)
  })

  it('lite 精简版应含 4 域且每域细目不超过 9（数字键容量）', () => {
    expect(BUILT_IN_LITE_TEMPLATE.domains).toHaveLength(4)
    for (const domain of BUILT_IN_LITE_TEMPLATE.domains) {
      const itemCount = domain.categories.reduce((sum, c) => sum + c.items.length, 0)
      expect(itemCount).toBeLessThanOrEqual(9)
    }
  })

  it('cinema 电影学院版应含 5 域（《电影艺术》第三部分章节结构）', () => {
    expect(BUILT_IN_CINEMA_TEMPLATE.domains).toHaveLength(5)
    const names = BUILT_IN_CINEMA_TEMPLATE.domains.map(d => d.name)
    expect(names).toEqual(['场面调度', '摄影', '剪辑', '声音', '叙事'])
  })

  it('内置模板归一化后细目应有可用的数字键映射顺序', () => {
    const { tags } = normalizeTemplate(BUILT_IN_LITE_TEMPLATE)
    const items = Object.values(tags).filter(t => t.parentId && tags[t.parentId]?.parentId)
    expect(items.length).toBeGreaterThanOrEqual(20)
  })
})
