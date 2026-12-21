import { describe, expect, it } from 'vitest'
import { buildFolderTree, buildTagHierarchy, buildTagTree, formatHierarchicalTagName, sortTagTreeHierarchically } from '../logic/tagTree'
import type { TagTree } from '../logic/tagTree'
import type { Mark, Tag } from '../logic/storage'

describe('buildTagTree', () => {
  it('应该能正确处理空数据', () => {
    const marksByUrl: Record<string, Mark[]> = {}
    const tagsMetadata: Record<string, Tag> = {}

    const tree = buildTagTree(marksByUrl, tagsMetadata)

    expect(tree).toHaveProperty('inbox')
    expect(tree.inbox.tagName).toBe('收集箱 (Inbox)')
    expect(tree.inbox.totalMarks).toBe(0)
    expect(Object.keys(tree.inbox.pages)).toHaveLength(0)
  })

  it('没有标签的标记应进入收集箱', () => {
    const marksByUrl: Record<string, Mark[]> = {
      'url-1': [
        { id: 'm1', url: 'url-1', text: 'text 1', createdAt: 100, note: '', color: 'blue', rangySerialized: '' },
      ],
    }
    const tagsMetadata: Record<string, Tag> = {}

    const tree = buildTagTree(marksByUrl, tagsMetadata)

    expect(tree.inbox.totalMarks).toBe(1)
    expect(tree.inbox.pages['url-1']).toBeDefined()
    expect(tree.inbox.pages['url-1'].totalMarks).toBe(1)
  })

  it('应该能按标签分类标记', () => {
    const marksByUrl: Record<string, Mark[]> = {
      'url-1': [
        { id: 'm1', url: 'url-1', text: 'text 1', createdAt: 100, tags: ['tag-1'], note: '', color: 'blue', rangySerialized: '' },
      ],
    }
    const tagsMetadata: Record<string, Tag> = {
      'tag-1': { id: 'tag-1', name: 'My Tag', color: 'red', createdAt: 50 },
    }

    const tree = buildTagTree(marksByUrl, tagsMetadata)

    expect(tree['tag-1']).toBeDefined()
    expect(tree['tag-1'].tagName).toBe('My Tag')
    expect(tree['tag-1'].totalMarks).toBe(1)
    expect(tree['tag-1'].pages['url-1']).toBeDefined()
    expect(tree.inbox.totalMarks).toBe(0)
  })

  it('同一个标记属于多个标签时应在多处显示', () => {
    const marksByUrl: Record<string, Mark[]> = {
      'url-1': [
        { id: 'm1', url: 'url-1', text: 'text 1', createdAt: 100, tags: ['tag-1', 'tag-2'], note: '', color: 'blue', rangySerialized: '' },
      ],
    }
    const tagsMetadata: Record<string, Tag> = {
      'tag-1': { id: 'tag-1', name: 'T1', color: 'red', createdAt: 50 },
      'tag-2': { id: 'tag-2', name: 'T2', color: 'green', createdAt: 60 },
    }

    const tree = buildTagTree(marksByUrl, tagsMetadata)

    expect(tree['tag-1'].totalMarks).toBe(1)
    expect(tree['tag-2'].totalMarks).toBe(1)
  })

  it('标签不存在时应退回到收集箱', () => {
    const marksByUrl: Record<string, Mark[]> = {
      'url-1': [
        { id: 'm1', url: 'url-1', text: 'text 1', createdAt: 100, tags: ['non-existent'], note: '', color: 'blue', rangySerialized: '' },
      ],
    }
    const tagsMetadata: Record<string, Tag> = {}

    const tree = buildTagTree(marksByUrl, tagsMetadata)

    expect(tree.inbox.totalMarks).toBe(1)
  })

  it('应该排除已标记为删除的标记', () => {
    const marksByUrl: Record<string, Mark[]> = {
      'url-1': [
        { id: 'm1', url: 'url-1', text: 'deleted', createdAt: 100, deletedAt: 200, note: '', color: 'blue', rangySerialized: '' },
      ],
    }
    const tagsMetadata: Record<string, Tag> = {}

    const tree = buildTagTree(marksByUrl, tagsMetadata)

    expect(tree.inbox.totalMarks).toBe(0)
  })
})

describe('buildTagHierarchy（parentId 层级展开）', () => {
  const hierarchyTags: Record<string, Tag> = {
    'dom-a': { id: 'dom-a', name: '剪辑节奏', color: '#F59E0B', createdAt: 1 },
    'dom-b': { id: 'dom-b', name: '镜头景别', color: '#3B82F6', createdAt: 2 },
    'cat-a1': { id: 'cat-a1', name: '转场', color: '#F59E0B', parentId: 'dom-a', createdAt: 3 },
    'item-a1': { id: 'item-a1', name: '匹配剪辑', color: '#F59E0B', parentId: 'cat-a1', createdAt: 4 },
    'item-b1': { id: 'item-b1', name: '特写', color: '#3B82F6', parentId: 'dom-b', createdAt: 5 },
    'flat': { id: 'flat', name: '普通标签', color: '#999', createdAt: 6 },
  }

  it('无 parentId 的 tag 应作为根节点（含普通存量标签）', () => {
    const roots = buildTagHierarchy(hierarchyTags)
    expect(roots.map(n => n.tag.id)).toEqual(['dom-a', 'dom-b', 'flat'])
  })

  it('子节点应挂到父节点 children 并按 createdAt 排序', () => {
    const roots = buildTagHierarchy(hierarchyTags)
    const domA = roots.find(n => n.tag.id === 'dom-a')!
    expect(domA.children.map(n => n.tag.id)).toEqual(['cat-a1'])
    expect(domA.children[0].children.map(n => n.tag.id)).toEqual(['item-a1'])
    const domB = roots.find(n => n.tag.id === 'dom-b')!
    expect(domB.children.map(n => n.tag.id)).toEqual(['item-b1'])
    expect(domB.children[0].children).toHaveLength(0)
  })

  it('parentId 指向缺失 tag 的孤儿应提升为根节点（防御）', () => {
    const orphaned: Record<string, Tag> = {
      ...hierarchyTags,
      orphan: { id: 'orphan', name: '孤儿', color: '#000', parentId: 'ghost-parent', createdAt: 7 },
    }
    const roots = buildTagHierarchy(orphaned)
    expect(roots.map(n => n.tag.id)).toContain('orphan')
    expect(roots.find(n => n.tag.id === 'orphan')!.children).toHaveLength(0)
  })

  it('空 metadata 返回空树', () => {
    expect(buildTagHierarchy({})).toEqual([])
  })

  it('循环引用应终止不悬挂（防御）', () => {
    const cyclic: Record<string, Tag> = {
      x: { id: 'x', name: 'X', color: '#000', parentId: 'y', createdAt: 1 },
      y: { id: 'y', name: 'Y', color: '#000', parentId: 'x', createdAt: 2 },
    }
    const roots = buildTagHierarchy(cyclic)
    expect(roots.length).toBeGreaterThanOrEqual(0)
  })
})

describe('formatHierarchicalTagName / sortTagTreeHierarchically', () => {
  const tags: Record<string, Tag> = {
    'dom-a': { id: 'dom-a', name: '剪辑节奏', color: '#F59E0B', createdAt: 1 },
    'cat-a1': { id: 'cat-a1', name: '转场', color: '#F59E0B', parentId: 'dom-a', createdAt: 2 },
    'item-a1': { id: 'item-a1', name: '匹配剪辑', color: '#F59E0B', parentId: 'cat-a1', createdAt: 3 },
    'flat': { id: 'flat', name: '普通标签', color: '#999', createdAt: 4 },
  }

  it('无层级 tag 返回原名', () => {
    expect(formatHierarchicalTagName('flat', tags)).toBe('普通标签')
    expect(formatHierarchicalTagName('dom-a', tags)).toBe('剪辑节奏')
  })

  it('层级 tag 返回域→类别→细目面包屑', () => {
    expect(formatHierarchicalTagName('item-a1', tags)).toBe('剪辑节奏 / 转场 / 匹配剪辑')
    expect(formatHierarchicalTagName('cat-a1', tags)).toBe('剪辑节奏 / 转场')
  })

  it('排序应父前子后（深度优先），inbox 保持首位，普通标签殿后', () => {
    const tree: TagTree = {
      'flat': { tagName: '普通标签', totalMarks: 0, pages: {} },
      'item-a1': { tagName: '匹配剪辑', totalMarks: 0, pages: {} },
      'inbox': { tagName: '收集箱 (Inbox)', totalMarks: 0, pages: {} },
      'cat-a1': { tagName: '转场', totalMarks: 0, pages: {} },
      'dom-a': { tagName: '剪辑节奏', totalMarks: 0, pages: {} },
    }
    const sorted = sortTagTreeHierarchically(tree, tags)
    expect(Object.keys(sorted)).toEqual(['inbox', 'dom-a', 'cat-a1', 'item-a1', 'flat'])
  })
})

describe('buildFolderTree（侧边栏层级折叠树）', () => {
  const tags: Record<string, Tag> = {
    'dom-a': { id: 'dom-a', name: '剪辑节奏', color: '#F59E0B', createdAt: 1 },
    'cat-a1': { id: 'cat-a1', name: '转场', color: '#F59E0B', parentId: 'dom-a', createdAt: 2 },
    'item-a1': { id: 'item-a1', name: '匹配剪辑', color: '#F59E0B', parentId: 'cat-a1', createdAt: 3 },
    'item-a2': { id: 'item-a2', name: '跳切', color: '#F59E0B', parentId: 'cat-a1', createdAt: 4 },
    'flat': { id: 'flat', name: '普通标签', color: '#999', createdAt: 5 },
  }

  function folder(name: string, total: number): TagTree[string] {
    return { tagName: name, totalMarks: total, pages: {} }
  }

  it('层级子桶应嵌套进父桶 children，根只含 inbox/域/普通标签', () => {
    const tree: TagTree = {
      'inbox': folder('inbox', 1),
      'dom-a': folder('剪辑节奏', 0),
      'cat-a1': folder('转场', 0),
      'item-a1': folder('匹配剪辑', 2),
      'flat': folder('普通标签', 1),
    }
    const roots = buildFolderTree(tree, tags)
    expect(roots.map(r => r.tagId)).toEqual(['inbox', 'dom-a', 'flat'])
    const dom = roots.find(r => r.tagId === 'dom-a')!
    expect(dom.children.map(c => c.tagId)).toEqual(['cat-a1'])
    expect(dom.children[0].children.map(c => c.tagId)).toEqual(['item-a1'])
  })

  it('域 totalMarks 应汇总子孙桶（自身 + 子树）', () => {
    const tree: TagTree = {
      'dom-a': folder('剪辑节奏', 1),
      'cat-a1': folder('转场', 2),
      'item-a1': folder('匹配剪辑', 3),
    }
    const roots = buildFolderTree(tree, tags)
    const dom = roots.find(r => r.tagId === 'dom-a')!
    expect(dom.folder.totalMarks).toBe(6)
    expect(dom.children[0].folder.totalMarks).toBe(5)
  })

  it('空子桶（totalMarks=0）应被过滤以消除滚动地狱', () => {
    const tree: TagTree = {
      'dom-a': folder('剪辑节奏', 1),
      'cat-a1': folder('转场', 0),
      'item-a1': folder('匹配剪辑', 0),
      'item-a2': folder('跳切', 2),
    }
    const roots = buildFolderTree(tree, tags)
    const dom = roots.find(r => r.tagId === 'dom-a')!
    // cat-a1 自身为 0 但子树有标记 → 保留；item-a1 全空 → 裁剪
    expect(dom.children).toHaveLength(1)
    expect(dom.children[0].tagId).toBe('cat-a1')
    expect(dom.children[0].children.map(c => c.tagId)).toEqual(['item-a2'])
  })

  it('inbox 与存量普通标签即使为空也恒保留（维持既有行为）', () => {
    const tree: TagTree = {
      'inbox': folder('收集箱 (Inbox)', 0),
      'flat': folder('普通标签', 0),
      'dom-a': folder('剪辑节奏', 0),
      'cat-a1': folder('转场', 0),
      'item-a1': folder('匹配剪辑', 0),
    }
    const roots = buildFolderTree(tree, tags)
    // 层级域全空被裁剪；inbox/flat 保留
    expect(roots.map(r => r.tagId)).toEqual(['inbox', 'flat'])
  })

  it('inbox 有标记时正常保留且计数正确', () => {
    const tree: TagTree = {
      inbox: folder('收集箱 (Inbox)', 5),
    }
    const roots = buildFolderTree(tree, tags)
    expect(roots).toHaveLength(1)
    expect(roots[0].folder.totalMarks).toBe(5)
  })

  it('搜索时父桶缺失的子桶应提升为根（平铺展示命中结果）', () => {
    const tree: TagTree = {
      'item-a1': folder('剪辑节奏 / 转场 / 匹配剪辑', 1),
    }
    const roots = buildFolderTree(tree, tags)
    expect(roots).toHaveLength(1)
    expect(roots[0].tagId).toBe('item-a1')
    expect(roots[0].children).toHaveLength(0)
  })

  it('域自身无标记但有子树时不应被裁剪', () => {
    const tree: TagTree = {
      'dom-a': folder('剪辑节奏', 0),
      'cat-a1': folder('转场', 0),
      'item-a1': folder('匹配剪辑', 2),
    }
    const roots = buildFolderTree(tree, tags)
    expect(roots.map(r => r.tagId)).toEqual(['dom-a'])
  })
})
