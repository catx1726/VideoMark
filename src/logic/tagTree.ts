import type { Mark, Tag } from './storage'

export interface MarkGroup {
  title: string
  level: number
  selector: string
  marks: Mark[]
  count: number
  order: number
}

export interface TagTree {
  [tagId: string]: {
    tagName: string
    totalMarks: number
    pages: Record<string, {
      pageTitle: string
      groups: MarkGroup[]
      totalMarks: number
    }>
  }
}

export function buildTagTree(
  marksByUrl: Record<string, Mark[]>,
  tagsMetadata: Record<string, Tag>,
): TagTree {
  const tree: TagTree = {
    inbox: { tagName: '收集箱 (Inbox)', totalMarks: 0, pages: {} },
  }

  Object.values(tagsMetadata).forEach((tag) => {
    tree[tag.id] = { tagName: tag.name, totalMarks: 0, pages: {} }
  })

  const sortedUrls = Object.entries(marksByUrl)
    .map(([url, marks]) => ({
      url,
      marks: marks.filter(m => !m.deletedAt),
      lastActive: marks.length > 0 ? Math.max(...marks.map(m => Math.max(m.createdAt, m.deletedAt || 0))) : 0,
    }))
    .filter(({ marks }) => marks.length > 0)
    .sort((a, b) => b.lastActive - a.lastActive)

  for (const { url, marks } of sortedUrls) {
    const pageTitle = marks[0]?.title || new URL(url).hostname

    for (const mark of marks) {
      const targetTags = mark.tags && mark.tags.length > 0 ? mark.tags : ['inbox']

      for (const tagId of targetTags) {
        const actualTagId = tree[tagId] ? tagId : 'inbox'

        if (!tree[actualTagId].pages[url]) {
          tree[actualTagId].pages[url] = { pageTitle, groups: [], totalMarks: 0 }
        }

        const pageEntry = tree[actualTagId].pages[url]
        pageEntry.totalMarks++
        tree[actualTagId].totalMarks++

        const contextTitle = mark.contextTitle || '未分类标记'
        const contextLevel = mark.contextLevel || 7
        const contextSelector = mark.contextSelector || 'body'
        const contextOrder = mark.contextOrder ?? -1

        let group = pageEntry.groups.find(g => g.title === contextTitle)
        if (!group) {
          group = {
            title: contextTitle,
            level: contextLevel,
            selector: contextSelector,
            marks: [],
            count: 0,
            order: contextOrder,
          }
          pageEntry.groups.push(group)
        }
        group.marks.push(mark)
      }
    }
  }

  Object.values(tree).forEach((folder) => {
    Object.values(folder.pages).forEach((page) => {
      page.groups.forEach((group) => {
        group.marks.sort((a, b) => {
          if (a.domIndex !== undefined && b.domIndex !== undefined)
            return a.domIndex - b.domIndex
          return a.createdAt - b.createdAt
        })
        group.count = group.marks.length
      })
      page.groups.sort((a, b) => a.order - b.order)
    })
  })

  return tree
}

export interface TagHierarchyNode {
  tag: Tag
  children: TagHierarchyNode[]
}

/**
 * 层级标签树（拆解模板：域 → 类别 → 细目；Analysis Mode 侧边栏/选择器渲染用）
 * - 无 parentId 的 tag 为根节点（含存量普通标签），按 createdAt 排序
 * - parentId 指向缺失 tag 的孤儿提升为根（防御）
 * - 循环引用不会悬挂（已入树节点不再重复展开）
 */
export function buildTagHierarchy(tagsMetadata: Record<string, Tag>): TagHierarchyNode[] {
  const nodes = new Map<string, TagHierarchyNode>()
  for (const tag of Object.values(tagsMetadata))
    nodes.set(tag.id, { tag, children: [] })

  const roots: TagHierarchyNode[] = []
  const resolved = new Set<string>()

  function attach(id: string, ancestors: Set<string>): TagHierarchyNode {
    const node = nodes.get(id)!
    if (resolved.has(id))
      return node
    resolved.add(id)

    const parentId = node.tag.parentId
    if (parentId && nodes.has(parentId) && !ancestors.has(parentId)) {
      ancestors.add(id)
      attach(parentId, ancestors).children.push(node)
      ancestors.delete(id)
    }
    else {
      roots.push(node)
    }

    return node
  }

  // 排序后挂链，保证 roots 与 children 的 createdAt 序
  const sorted = [...Object.values(tagsMetadata)].sort((a, b) => a.createdAt - b.createdAt)
  for (const tag of sorted)
    attach(tag.id, new Set())

  roots.sort((a, b) => a.tag.createdAt - b.tag.createdAt)
  return roots
}

/**
 * 层级面包屑命名：细目桶显示「域 / 类别 / 细目」，无层级 tag 原名（侧边栏文件夹标题用）
 */
export function formatHierarchicalTagName(tagId: string, tagsMetadata: Record<string, Tag>): string {
  const names: string[] = []
  let current = tagsMetadata[tagId]
  if (!current)
    return tagId
  names.push(current.name)
  while (current.parentId && tagsMetadata[current.parentId]) {
    current = tagsMetadata[current.parentId]
    names.unshift(current.name)
  }
  return names.join(' / ')
}

/**
 * 聚合树排序：inbox 首位 → 层级域深度优先（父前子后）→ 存量普通标签殿后
 * 返回新对象（key 插入序即渲染序），不改动入参
 */
export function sortTagTreeHierarchically(
  tree: TagTree,
  tagsMetadata: Record<string, Tag>,
): TagTree {
  const hierarchy = buildTagHierarchy(tagsMetadata)
  const ordered: TagTree = {}

  // inbox 恒首位
  if (tree.inbox)
    ordered.inbox = tree.inbox

  const pushWithDescendants = (node: TagHierarchyNode) => {
    if (tree[node.tag.id])
      ordered[node.tag.id] = tree[node.tag.id]
    // 按 createdAt 序展开子桶（buildTagHierarchy 的 children 已按挂链序）
    const children = [...node.children].sort((a, b) => a.tag.createdAt - b.tag.createdAt)
    for (const child of children)
      pushWithDescendants(child)
  }
  for (const root of hierarchy)
    pushWithDescendants(root)

  // 普通存量标签殿后（保持原树顺序）
  for (const [tagId, folder] of Object.entries(tree)) {
    if (!ordered[tagId])
      ordered[tagId] = folder
  }

  return ordered
}

export interface TagFolderEntry {
  tagId: string
  folder: TagTree[string]
  children: TagFolderEntry[]
}

/**
 * 侧边栏层级折叠树（滚动地狱修复）：
 * - 层级子桶（类别/细目）嵌套进父桶 children，根层只留 inbox/域/存量标签
 * - 父桶 totalMarks 汇总子树（自身 + 全部子孙）
 * - 裁剪范围仅限层级桶（模板域/类别/细目）：全空子树裁剪，消除模板激活后的空桶平铺
 * - inbox 与存量普通标签恒保留（空时由 UI 灰显，维持既有行为）
 * - 搜索过滤后父桶缺失的子桶提升为根（平铺展示命中结果）
 */
export function buildFolderTree(
  tree: TagTree,
  tagsMetadata: Record<string, Tag>,
  options: { pruneEmpty?: boolean } = {},
): TagFolderEntry[] {
  const pruneEmpty = options.pruneEmpty ?? true
  const byId = new Map<string, TagFolderEntry>()
  const roots: TagFolderEntry[] = []

  // 模板桶集合：parentId 链上的任何节点（域根 / 类别 / 细目）都算
  const templateBucketIds = new Set<string>()
  for (const tag of Object.values(tagsMetadata)) {
    if (tag.parentId) {
      templateBucketIds.add(tag.parentId)
      templateBucketIds.add(tag.id)
    }
  }

  // tree 已按父前子后排序（sortTagTreeHierarchically），先序遍历保证父先注册
  for (const [tagId, folder] of Object.entries(tree)) {
    const entry: TagFolderEntry = { tagId, folder, children: [] }
    byId.set(tagId, entry)

    const parentId = tagsMetadata[tagId]?.parentId
    const parent = parentId ? byId.get(parentId) : undefined
    if (parent)
      parent.children.push(entry)
    else
      roots.push(entry)
  }

  const prune = (entry: TagFolderEntry): boolean => {
    entry.children = entry.children.filter(prune)
    // children 先处理完毕：其 totalMarks 已含各自子树，单遍自底向上即得全和
    const subtreeTotal = entry.children.reduce((sum, c) => sum + c.folder.totalMarks, 0)
    const total = entry.folder.totalMarks + subtreeTotal
    entry.folder = { ...entry.folder, totalMarks: total }
    if (!pruneEmpty)
      return true
    return !templateBucketIds.has(entry.tagId) || total > 0
  }

  return roots.filter(prune)
}
