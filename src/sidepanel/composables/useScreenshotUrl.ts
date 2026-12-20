import { useIntersectionObserver } from '@vueuse/core'
import { type Ref, onScopeDispose, ref, shallowRef } from 'vue-demi'
import { getScreenshotBlob } from '~/logic/screenshotStore'

/** 仅依赖截图引用字段的宽松结构类型，避免耦合完整 Mark */
export interface ScreenshotRefLike {
  screenshot?: string
  screenshotId?: string
}

/**
 * 统一解析标记截图的展示 URL（Issue #3 渲染层适配）：
 * - 旧格式 `mark.screenshot`（data URL）直接使用
 * - 新格式 `mark.screenshotId` → IndexedDB Blob → objectURL（scope 销毁时 revoke）
 * - `eager: false`（默认）时等待 `el` 进入视口才发起 IDB 读取（lazy load）
 *
 * 仅可在扩展页面上下文使用（sidepanel/options/popup）；
 * content script 的 IndexedDB 属于页面 origin，禁止调用。
 */
export function useScreenshotUrl(
  mark: ScreenshotRefLike,
  options: { eager?: boolean } = {},
): {
    url: Ref<string | undefined>
    loading: Ref<boolean>
    /** lazy 模式下绑定到缩略图根元素的 ref，进入视口自动触发加载 */
    el: Ref<HTMLElement | undefined>
  } {
  const { eager = false } = options
  const url = shallowRef<string | undefined>(undefined)
  const loading = ref(false)
  const el = ref<HTMLElement | undefined>()

  let objectUrl: string | undefined
  let started = false

  onScopeDispose(() => {
    if (objectUrl)
      URL.revokeObjectURL(objectUrl)
  })

  async function load() {
    if (started || loading.value)
      return
    started = true

    if (mark.screenshot) {
      url.value = mark.screenshot
      return
    }

    if (!mark.screenshotId)
      return

    loading.value = true
    try {
      const blob = await getScreenshotBlob(mark.screenshotId)
      if (blob) {
        // 预览/导出等场景需要可序列化的 dataURL；展示场景 objectURL 更省内存，
        // 这里统一 objectURL，需要 dataURL 的场景走 background 解析
        objectUrl = URL.createObjectURL(blob)
        url.value = objectUrl
      }
    }
    catch (error) {
      console.warn('[useScreenshotUrl] Failed to load screenshot blob:', error)
    }
    finally {
      loading.value = false
    }
  }

  if (eager || mark.screenshot) {
    load()
  }
  else {
    // vueuse 11 的 UseIntersectionObserverOptions 无 once，进入视口后手动 stop
    const { stop } = useIntersectionObserver(el, ([entry]) => {
      if (entry?.isIntersecting) {
        stop()
        load()
      }
    })
  }

  return { url, loading, el }
}
