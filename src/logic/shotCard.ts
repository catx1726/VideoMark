import type { Mark, Tag } from './storage'

export interface ShotCard {
  id: string
  url: string
  marks: Mark[]
  startTime: number
  endTime: number
  domains: string[]
  items: string[]
  screenshotId?: string
  notes: string[]
}

export interface ShotCardOptions {
  /** 自动合并的时间邻近阈值（秒），默认 5；相邻差 < N 秒才合并 */
  gapSeconds?: number
}

const DEFAULT_GAP_SECONDS = 5

/** 拆解标记的聚合组标题（content script 创建流与侧边栏渲染层共用） */
export const ANALYSIS_GROUP_TITLE = '🎯 镜头拆解'

/** 卡内全部打点均属手动组（shotGroupId）→ 手动镜头（自动卡无 groupId） */
export function isManualShot(card: ShotCard): boolean {
  return card.marks.length > 0 && card.marks.every(m => !!m.shotGroupId)
}

/**
 * 解析单个标记的域根集合：细目 → 类别 → 域（沿 parentId 链回溯，保序去重）
 * 无层级 tag（如 inbox）解析为自身（根无子节点 → 不具备自动合并资格）
 */
export function resolveMarkDomains(mark: Mark, tagsMetadata: Record<string, Tag>): string[] {
  const domains: string[] = []
  const seen = new Set<string>()

  for (const tagId of mark.tags ?? []) {
    let current = tagsMetadata[tagId]
    if (!current)
      continue
    while (current.parentId && tagsMetadata[current.parentId])
      current = tagsMetadata[current.parentId]
    if (!seen.has(current.id)) {
      seen.add(current.id)
      domains.push(current.id)
    }
  }

  return domains
}

function sortKey(mark: Mark): number {
  return mark.timestamp ?? mark.createdAt
}

function toCard(rawMarks: Mark[], url: string, tagsMetadata: Record<string, Tag>): ShotCard {
  const marks = [...rawMarks].sort((a, b) => sortKey(a) - sortKey(b))
  const domainSet = new Set<string>()
  const items: string[] = []
  const itemSeen = new Set<string>()
  const notes: string[] = []
  let screenshotId: string | undefined

  for (const mark of marks) {
    for (const domain of resolveMarkDomains(mark, tagsMetadata))
      domainSet.add(domain)
    for (const tagId of mark.tags ?? []) {
      const tag = tagsMetadata[tagId]
      if (tag?.parentId && !itemSeen.has(tagId)) {
        itemSeen.add(tagId)
        items.push(tagId)
      }
    }
    if (!screenshotId && mark.screenshotId)
      screenshotId = mark.screenshotId
    if (mark.note && mark.note.trim())
      notes.push(mark.note.trim())
  }

  return {
    id: `shot-${marks[0].id}`,
    url,
    marks,
    startTime: sortKey(marks[0]),
    endTime: sortKey(marks[marks.length - 1]),
    domains: [...domainSet],
    items,
    screenshotId,
    notes,
  }
}

/**
 * 镜头卡聚合（纯函数）：
 * 1) 按 URL 分桶（跨 URL 天然隔离）
 * 2) 手动组（shotGroupId）强制合并，优先于自动规则（无视 gap/共享域/直播/excluded）
 * 3) 其余打点按时间排序后自动贪心链式合并：相邻差 < gapSeconds 且共享 ≥1 层级域
 * 4) 不满足自动条件的打点（直播/excluded/无 timestamp/无层级 tag）自成卡
 */
export function buildShotCards(
  marks: Mark[],
  tagsMetadata: Record<string, Tag>,
  options?: ShotCardOptions,
): ShotCard[] {
  const gapSeconds = options?.gapSeconds ?? DEFAULT_GAP_SECONDS

  // 域根资格表：只有作为他人 parentId 出现过的根（层级域）才具备自动合并资格
  const domainHasChildren = new Set<string>()
  for (const tag of Object.values(tagsMetadata)) {
    if (tag.parentId)
      domainHasChildren.add(tag.parentId)
  }

  const alive = marks.filter(m => !m.deletedAt)

  // 按 URL 分桶
  const buckets = new Map<string, Mark[]>()
  for (const mark of alive) {
    const bucket = buckets.get(mark.url)
    if (bucket)
      bucket.push(mark)
    else
      buckets.set(mark.url, [mark])
  }

  const cards: ShotCard[] = []

  for (const [url, bucketMarks] of buckets) {
    bucketMarks.sort((a, b) => sortKey(a) - sortKey(b))

    // 1) 手动组提取
    const manualGroups = new Map<string, Mark[]>()
    const rest: Mark[] = []
    for (const mark of bucketMarks) {
      if (mark.shotGroupId) {
        const group = manualGroups.get(mark.shotGroupId)
        if (group)
          group.push(mark)
        else
          manualGroups.set(mark.shotGroupId, [mark])
      }
      else {
        rest.push(mark)
      }
    }
    for (const group of manualGroups.values())
      cards.push(toCard(group, url, tagsMetadata))

    // 2) 自动贪心链式合并
    let chain: { marks: Mark[], domainSet: Set<string>, eligible: Set<string>, endTime: number } | null = null

    const flush = () => {
      if (chain)
        cards.push(toCard(chain.marks, url, tagsMetadata))
      chain = null
    }

    for (const mark of rest) {
      const domains = resolveMarkDomains(mark, tagsMetadata)
      const eligibleDomains = domains.filter(d => domainHasChildren.has(d))
      const canAutoMerge = !mark.isLive && !mark.shotExcluded && mark.timestamp !== undefined && eligibleDomains.length > 0

      if (
        canAutoMerge
        && chain
        && eligibleDomains.some(d => chain!.eligible.has(d))
        && sortKey(mark) - chain.endTime < gapSeconds
      ) {
        chain.marks.push(mark)
        chain.endTime = sortKey(mark)
        for (const d of domains)
          chain.domainSet.add(d)
        for (const d of eligibleDomains)
          chain.eligible.add(d)
      }
      else {
        flush()
        chain = {
          marks: [mark],
          domainSet: new Set(domains),
          eligible: new Set(eligibleDomains),
          endTime: sortKey(mark),
        }
      }
    }
    flush()
  }

  cards.sort((a, b) => a.startTime - b.startTime)
  return cards
}
