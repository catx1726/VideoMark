/**
 * 截图 Blob 存储层（IndexedDB）
 *
 * 架构约束：base64 截图严禁写入 storage.local（写放大/广播风暴根因，见 Issue #3）。
 * 本模块是截图 Blob 的唯一持久化出口。
 *
 * ⚠️ content script 的 IndexedDB 属于页面 origin 而非扩展——
 * 本模块只允许在 background（service worker）与扩展页面（sidepanel/options/popup）中调用。
 */

const DB_NAME = 'videomark-screenshots'
const DB_VERSION = 1
const STORE_NAME = 'screenshots'

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE_NAME))
        db.createObjectStore(STORE_NAME)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('[screenshotStore] Failed to open database'))
  })
}

async function withStore<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDatabase()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, mode)
      const request = action(tx.objectStore(STORE_NAME))
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error ?? new Error('[screenshotStore] Request failed'))
    })
  }
  finally {
    db.close()
  }
}

export async function putScreenshot(id: string, blob: Blob): Promise<void> {
  await withStore('readwrite', store => store.put(blob, id) as IDBRequest<IDBValidKey>)
}

export async function getScreenshotBlob(id: string): Promise<Blob | undefined> {
  return withStore('readonly', store => store.get(id) as IDBRequest<Blob | undefined>)
}

export async function hasScreenshot(id: string): Promise<boolean> {
  const value = await withStore('readonly', store => store.get(id) as IDBRequest<Blob | undefined>)
  return value != null
}

export async function removeScreenshot(id: string): Promise<void> {
  await withStore('readwrite', store => store.delete(id) as IDBRequest<undefined>)
}

export async function listScreenshotIds(): Promise<string[]> {
  const keys = await withStore('readonly', store => store.getAllKeys() as IDBRequest<IDBValidKey[]>)
  return keys.map(String)
}

export async function screenshotStoreEstimateUsage(): Promise<number> {
  const keys = await withStore('readonly', store => store.getAllKeys() as IDBRequest<IDBValidKey[]>)
  const blobs = await Promise.all(keys.map(key => getScreenshotBlob(String(key))))
  return blobs.reduce((total, blob) => total + (blob?.size ?? 0), 0)
}

/** 解析 data URL 的 base64 段为 Uint8Array（手工解析，兼容无 FileReader 的 service worker 环境） */
export function dataUrlToBlob(dataUrl: string): Blob {
  const match = /^data:([^;,]+)(;base64)?,([\s\S]*)$/.exec(dataUrl)
  if (!match)
    throw new Error('[screenshotStore] Invalid data URL')

  const mimeType = match[1] || 'application/octet-stream'
  const isBase64 = match[2] === ';base64'
  const payload = match[3]

  if (!isBase64)
    return new Blob([decodeURIComponent(payload)], { type: mimeType })

  const binary = atob(payload)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++)
    bytes[i] = binary.charCodeAt(i)

  return new Blob([bytes], { type: mimeType })
}

/** Blob → data URL。使用 arrayBuffer + btoa，不依赖 FileReader（MV3 service worker 无 FileReader） */
export async function blobToDataUrl(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer()
  const bytes = new Uint8Array(buffer)
  let binary = ''
  const CHUNK_SIZE = 0x8000
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE)
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK_SIZE))

  const mimeType = blob.type || 'application/octet-stream'
  return `data:${mimeType};base64,${btoa(binary)}`
}

export interface ScreenshotRefRecord {
  id: string
  screenshotId?: string
}

/**
 * 比较前后两份 marks 快照，返回被移除标记携带的 screenshotId（去重）。
 * 用于物理删除标记时同步清理 Blob，防止孤儿截图。
 */
export function collectRemovedScreenshotIds(
  before: Record<string, ScreenshotRefRecord[]>,
  after: Record<string, ScreenshotRefRecord[]>,
): string[] {
  const removed = new Set<string>()

  for (const [url, marks] of Object.entries(before)) {
    const afterUrls = after[url]
    if (!afterUrls) {
      marks.forEach((m) => {
        if (m.screenshotId)
          removed.add(m.screenshotId)
      })
      continue
    }
    const afterIds = new Set(afterUrls.map(m => m.id))
    marks.forEach((m) => {
      if (m.screenshotId && !afterIds.has(m.id))
        removed.add(m.screenshotId)
    })
  }

  return [...removed]
}
