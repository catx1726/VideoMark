import type { Tag } from './storage'

// --- 模板 JSON 形状（id 可缺省，归一化阶段确定性生成）---

export interface TemplateItem {
  id?: string
  name: string
}

export interface TemplateCategory {
  id?: string
  name: string
  items: TemplateItem[]
}

export interface TemplateDomain {
  id?: string
  name: string
  color?: string
  categories: TemplateCategory[]
}

export interface AnalysisTemplate {
  id: string
  name: string
  version?: number
  domains: TemplateDomain[]
}

export type ValidateResult
  = | { ok: true, template: AnalysisTemplate }
    | { ok: false, error: string }

export interface NormalizedTemplate {
  template: AnalysisTemplate
  tags: Record<string, Tag>
}

// 域级缺省色板（品牌 amber 打头）
const DOMAIN_COLORS = ['#F59E0B', '#3B82F6', '#10B981', '#EF4444', '#8B5CF6', '#EC4899']

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

/** 归一化 id 冲突改缀：-r2、-r3 … */
function dedupeId(candidate: string, used: Set<string>): string {
  let id = candidate
  let n = 2
  while (used.has(id)) {
    id = `${candidate}-r${n}`
    n++
  }
  used.add(id)
  return id
}

/**
 * 模板 JSON schema 校验（纯函数）
 * 只做形状与显式 id 唯一性检查；缺 id 合法（由 normalizeTemplate 生成）
 */
export function validateTemplate(input: unknown): ValidateResult {
  if (!isRecord(input))
    return { ok: false, error: '模板必须是 JSON 对象' }

  if (!hasText(input.name))
    return { ok: false, error: '缺少模板名称' }
  if (!Array.isArray(input.domains) || input.domains.length === 0)
    return { ok: false, error: '缺少 domains（至少一个域）' }

  const usedIds = new Set<string>()
  const reserve = (id: unknown, label: string): string | null => {
    if (id === undefined)
      return null
    if (typeof id !== 'string' || id.length === 0)
      return `${label} id 必须是非空字符串`
    if (usedIds.has(id))
      return `${label} id 重复：${id}`
    usedIds.add(id)
    return null
  }

  if (input.id !== undefined) {
    const idError = reserve(input.id, '模板')
    if (idError)
      return { ok: false, error: idError }
  }

  for (const domain of input.domains) {
    if (!isRecord(domain))
      return { ok: false, error: '域必须是对象' }
    if (!hasText(domain.name))
      return { ok: false, error: '域缺少名称' }
    if (!Array.isArray(domain.categories) || domain.categories.length === 0)
      return { ok: false, error: `域「${domain.name}」缺少 categories（至少一个类别）` }

    const domainIdError = reserve(domain.id, '域')
    if (domainIdError)
      return { ok: false, error: domainIdError }

    for (const category of domain.categories) {
      if (!isRecord(category))
        return { ok: false, error: '类别必须是对象' }
      if (!hasText(category.name))
        return { ok: false, error: `域「${domain.name}」中存在缺名的类别` }
      if (!Array.isArray(category.items) || category.items.length === 0)
        return { ok: false, error: `类别「${category.name}」缺少 items（至少一个细目）` }

      const categoryIdError = reserve(category.id, '类别')
      if (categoryIdError)
        return { ok: false, error: categoryIdError }

      for (const item of category.items) {
        if (!isRecord(item))
          return { ok: false, error: '细目必须是对象' }
        if (!hasText(item.name))
          return { ok: false, error: `类别「${category.name}」中存在缺名的细目` }

        const itemIdError = reserve(item.id, '细目')
        if (itemIdError)
          return { ok: false, error: itemIdError }
      }
    }
  }

  return { ok: true, template: input as unknown as AnalysisTemplate }
}

/**
 * 模板归一化（纯函数）：
 * 1) 为缺省 id 生成确定性 id（`${templateId}-d{i}-c{j}-i{k}`），同模板内冲突自动改缀
 * 2) 树形结构展开为带 parentId 的扁平 Tag 表（域/类别/细目三层全部入库）
 * 3) 细目/类别继承域颜色（缺省走色板轮转）
 */
export function normalizeTemplate(input: AnalysisTemplate): NormalizedTemplate {
  const baseId = input.id || 'custom'
  const usedIds = new Set<string>([baseId])
  const tags: Record<string, Tag> = {}
  const now = Date.now()

  const template: AnalysisTemplate = {
    ...input,
    id: baseId,
    domains: input.domains.map((domain, di) => {
      const domainId = domain.id
        ? dedupeId(domain.id, usedIds)
        : dedupeId(`${baseId}-d${di}`, usedIds)
      const domainColor = domain.color || DOMAIN_COLORS[di % DOMAIN_COLORS.length]

      tags[domainId] = { id: domainId, name: domain.name.trim(), color: domainColor, createdAt: now }

      const categories = domain.categories.map((category, ci) => {
        const categoryId = category.id && !usedIds.has(category.id)
          ? dedupeId(category.id, usedIds)
          : dedupeId(`${domainId}-c${ci}`, usedIds)

        tags[categoryId] = { id: categoryId, name: category.name.trim(), color: domainColor, parentId: domainId, createdAt: now }

        const items = category.items.map((item, ii) => {
          const itemId = item.id && !usedIds.has(item.id)
            ? dedupeId(item.id, usedIds)
            : dedupeId(`${categoryId}-i${ii}`, usedIds)

          tags[itemId] = { id: itemId, name: item.name.trim(), color: domainColor, parentId: categoryId, createdAt: now }

          return { ...item, id: itemId }
        })

        return { ...category, id: categoryId, items }
      })

      return { ...domain, id: domainId, color: domainColor, categories }
    }),
  }

  return { template, tags }
}
