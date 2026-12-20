import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import StorageManager from '../sidepanel/components/StorageManager.vue'

// StorageManager 传递依赖 settings → useWebExtensionStorage → webextension-polyfill，
// jsdom 下 polyfill 顶层加载会因非扩展环境抛错，与被测逻辑无关，直接 mock
vi.mock('webextension-polyfill', () => ({
  default: {
    storage: {
      local: { get: vi.fn(), set: vi.fn(), remove: vi.fn() },
      onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
    },
  },
  storage: {
    local: { get: vi.fn(), set: vi.fn(), remove: vi.fn() },
    onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
  },
}))

const MB = 1024 * 1024

function mountManager(usageBytes: number) {
  return mount(StorageManager, {
    props: {
      storageUsage: usageBytes,
      storageQuota: 10 * MB,
      storageUsagePercent: (usageBytes / (10 * MB)) * 100,
    },
  })
}

describe('storageManager quota guard (AC-4: 超阈值 UI 警告，非静默)', () => {
  it('should_show_warning_banner_when_usage_exceeds_soft_limit', () => {
    const wrapper = mountManager(8.5 * MB)
    const text = wrapper.text()
    expect(text).toContain('8MB 软阈值')
    expect(text).toContain('8.5MB')
  })

  it('should_not_show_warning_below_soft_limit', () => {
    const wrapper = mountManager(5 * MB)
    expect(wrapper.text()).not.toContain('软阈值')
  })

  it('should_not_show_warning_exactly_at_soft_limit', () => {
    const wrapper = mountManager(8 * MB)
    expect(wrapper.text()).not.toContain('软阈值')
  })
})
