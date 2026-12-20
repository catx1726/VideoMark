import { nextTick } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { storage } from 'webextension-polyfill'
import { useWebExtensionStorage } from '../composables/useWebExtensionStorage'

// 模拟 webextension-polyfill 的 storage
vi.mock('webextension-polyfill', () => ({
  storage: {
    local: {
      get: vi.fn(),
      set: vi.fn(),
      remove: vi.fn(),
    },
    onChanged: {
      addListener: vi.fn(),
      removeListener: vi.fn(),
    },
  },
}))

describe('storage Fix Refinement', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('should NOT write default values to storage during initialization by default', async () => {
    vi.mocked(storage.local.get).mockResolvedValue({})
    const setSpy = vi.spyOn(storage.local, 'set')

    const { dataReady } = useWebExtensionStorage('test-key', { a: 1 })
    await dataReady

    expect(setSpy).not.toHaveBeenCalled()
  })

  it('should merge defaults when mergeDefaults is true even if writeDefaults is false', async () => {
    // 模拟磁盘上有旧数据，缺少字段 'b'
    vi.mocked(storage.local.get).mockResolvedValue({ 'test-key': JSON.stringify({ a: 1 }) })

    const { data, dataReady } = useWebExtensionStorage('test-key', { a: 0, b: 2 }, { mergeDefaults: true })
    await dataReady

    // 应该保留磁盘上的 a: 1，并补充默认的 b: 2
    expect(data.value).toEqual({ a: 1, b: 2 })
  })

  it('should NOT merge defaults when mergeDefaults is false', async () => {
    // 模拟磁盘上有旧数据，缺少字段 'b'
    vi.mocked(storage.local.get).mockResolvedValue({ 'test-key': JSON.stringify({ a: 1 }) })

    const { data, dataReady } = useWebExtensionStorage('test-key', { a: 0, b: 2 }, { mergeDefaults: false })
    await dataReady

    // 不应该合并，只保留磁盘上的 a: 1 (类型系统外可能会丢失 b)
    expect(data.value).toEqual({ a: 1 })
  })

  it('should allow blocking operation on timeout in background logic', async () => {
    // 模拟 ensureReady 逻辑 (手动模拟，因为测试环境不直接运行 background/main.ts)
    const ensureReady = async (timeoutMs: number, dataReady: Promise<any>) => {
      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('timeout')), timeoutMs),
      )
      await Promise.race([dataReady, timeoutPromise])
    }

    const hangingPromise = new Promise(() => {}) // 永不 resolve

    await expect(ensureReady(10, hangingPromise)).rejects.toThrow('timeout')
  })
})

describe('write coalescing (AC-3: 写合并)', () => {
  it('should coalesce rapid writes into a single set when writeDebounceMs is set', async () => {
    vi.useFakeTimers()
    try {
      vi.mocked(storage.local.get).mockResolvedValue({})
      const setSpy = vi.mocked(storage.local.set)

      const { data, dataReady } = useWebExtensionStorage(
        'debounce-key',
        { count: 0 },
        { writeDebounceMs: 300 },
      )
      await dataReady
      expect(setSpy).not.toHaveBeenCalled()

      // 生产场景是跨 tick 的连续编辑（如逐键输入 note）——同步合并 Vue flush 已能做到，
      // 写合并要解决的是跨 tick 连续 set
      data.value = { count: 1 }
      await vi.advanceTimersByTimeAsync(10)
      data.value = { count: 2 }
      await vi.advanceTimersByTimeAsync(10)
      data.value = { count: 3 }
      await vi.advanceTimersByTimeAsync(10)

      // debounce 窗口内零落盘
      expect(setSpy).not.toHaveBeenCalled()

      // debounce 到期：3 次编辑只产生 1 次写盘，且写入最终状态
      await vi.advanceTimersByTimeAsync(300)
      expect(setSpy).toHaveBeenCalledTimes(1)
      const payload = setSpy.mock.calls[0][0] as Record<string, string>
      expect(JSON.parse(payload['debounce-key'])).toEqual({ count: 3 })
    }
    finally {
      vi.useRealTimers()
    }
  })

  it('should write immediately when writeDebounceMs is not set (default behavior)', async () => {
    vi.mocked(storage.local.get).mockResolvedValue({})
    const setSpy = vi.mocked(storage.local.set)

    const { data, dataReady } = useWebExtensionStorage('immediate-key', { a: 0 })
    await dataReady

    data.value = { a: 1 }
    await nextTick()
    // 只统计本 key 的写入（隔离其他用例假定时器残留的可能污染）
    const keyCalls = () => setSpy.mock.calls.filter(call => Object.keys(call[0] as object).includes('immediate-key'))
    await vi.waitFor(() => {
      expect(keyCalls()).toHaveLength(1)
    })
    const payload = keyCalls()[0][0] as Record<string, string>
    expect(JSON.parse(payload['immediate-key'])).toEqual({ a: 1 })
  })
})
