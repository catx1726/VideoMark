// @vitest-environment node
import 'fake-indexeddb/auto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

// useScreenshotUrl 依赖 Vue effect scope（onScopeDispose），在受控 scope 中运行
import { effectScope } from 'vue-demi'
import { getScreenshotBlob, putScreenshot } from '../logic/screenshotStore'
import { useScreenshotUrl } from '../sidepanel/composables/useScreenshotUrl'

// node 环境无 URL.createObjectURL（仅浏览器/Worker 提供），stub 后验证对象 URL 生命周期
beforeAll(() => {
  ;(URL as any).createObjectURL = vi.fn(() => `blob:mock-${Math.random().toString(36).slice(2)}`)
  ;(URL as any).revokeObjectURL = vi.fn()
})
afterAll(() => {
  delete (URL as any).createObjectURL
  delete (URL as any).revokeObjectURL
})

const RED_PIXEL_DATA_URL
  = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwcJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPDs0NDX/wAALCAABAAEBAREA/8QAFAABAQAAAAAAAAAAAAAAAAAAAAn/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AJgA/9k='

describe('useScreenshotUrl (兼容双格式)', () => {
  it('should_return_data_url_directly_for_legacy_screenshot_field', () => {
    const scope = effectScope()
    scope.run(() => {
      const { url } = useScreenshotUrl({ screenshot: RED_PIXEL_DATA_URL })
      expect(url.value).toBe(RED_PIXEL_DATA_URL)
    })
    scope.stop()
  })

  it('should_resolve_object_url_from_indexeddb_by_screenshot_id', async () => {
    await putScreenshot('shot-1', new Blob(['fake-image-bytes'], { type: 'image/jpeg' }))

    const scope = effectScope()
    const result = scope.run(() => useScreenshotUrl({ screenshotId: 'shot-1' }, { eager: true }))!

    // dataUrl 展示需要等待 IDB 解析完成
    await vi.waitFor(() => {
      expect(result.url.value).toBeTruthy()
    })
    expect(result.url.value).toMatch(/^blob:/)
    scope.stop()
  })

  it('should_return_undefined_when_no_screenshot_reference', () => {
    const scope = effectScope()
    scope.run(() => {
      const { url } = useScreenshotUrl({})
      expect(url.value).toBeUndefined()
    })
    scope.stop()
  })

  it('should_revoke_object_url_on_scope_dispose', async () => {
    await putScreenshot('shot-2', new Blob(['x'], { type: 'image/jpeg' }))
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL')

    const scope = effectScope()
    const result = scope.run(() => useScreenshotUrl({ screenshotId: 'shot-2' }, { eager: true }))!
    await vi.waitFor(() => {
      expect(result.url.value).toMatch(/^blob:/)
    })

    scope.stop()
    expect(revokeSpy).toHaveBeenCalledWith(result.url.value)
    revokeSpy.mockRestore()
  })

  it('should_expose_has_screenshot_false_for_missing_blob', async () => {
    // IDB 中无 shot-missing 对应 Blob
    expect(await getScreenshotBlob('shot-missing')).toBeUndefined()

    const scope = effectScope()
    const result = scope.run(() => useScreenshotUrl({ screenshotId: 'shot-missing' }, { eager: true }))!
    await vi.waitFor(() => {
      expect(result.loading.value).toBe(false)
    })
    expect(result.url.value).toBeUndefined()
    scope.stop()
  })
})
