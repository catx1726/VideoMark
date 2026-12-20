import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import CoachTip from '../contentScripts/views/CoachTip.vue'

vi.mock('webextension-polyfill', () => {
  const { polyfillMock } = { polyfillMock: { commands: { getAll: vi.fn(async () => [
    { name: 'quick-video-mark', shortcut: 'Ctrl+Shift+S' },
  ]) } } }
  return { default: polyfillMock, ...polyfillMock }
})

const mountOptions = { global: { stubs: ['transition'] } }

interface Exposed {
  show: () => Promise<void>
  hide: () => void
}

describe('coachTip 组件（首次引导浮层）', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('show() 后可见且展示静默标记键位', async () => {
    const wrapper = mount(CoachTip, mountOptions)
    await (wrapper.vm as unknown as Exposed).show()
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Ctrl+Shift+S')
    })
    expect(wrapper.find('.coach-tip').exists()).toBe(true)
  })

  it('hide() 后不可见（幂等，重复 hide 不抛错）', async () => {
    const wrapper = mount(CoachTip, mountOptions)
    const exposed = wrapper.vm as unknown as Exposed
    await exposed.show()
    await nextTick()
    exposed.hide()
    await nextTick()
    expect(wrapper.find('.coach-tip').exists()).toBe(false)
    exposed.hide()
    await nextTick()
    expect(wrapper.find('.coach-tip').exists()).toBe(false)
  })

  it('重复 show()（未先 hide）不清空可见态（孤儿定时器已清理）', async () => {
    vi.useFakeTimers()
    try {
      const wrapper = mount(CoachTip, mountOptions)
      const exposed = wrapper.vm as unknown as Exposed
      await exposed.show()
      vi.advanceTimersByTime(3000)
      await exposed.show()
      vi.advanceTimersByTime(3000)
      await nextTick()
      // 第一次 show 的定时器若未清理，此处已到 6s 截止点会误隐藏
      expect(wrapper.find('.coach-tip').exists()).toBe(true)
      vi.advanceTimersByTime(3000)
      await nextTick()
      expect(wrapper.find('.coach-tip').exists()).toBe(false)
    }
    finally {
      vi.useRealTimers()
    }
  })

  it('任意 mousedown 消失（capture 监听）', async () => {
    const wrapper = mount(CoachTip, mountOptions)
    const exposed = wrapper.vm as unknown as Exposed
    await exposed.show()
    await nextTick()
    expect(wrapper.find('.coach-tip').exists()).toBe(true)
    window.dispatchEvent(new MouseEvent('mousedown'))
    await nextTick()
    expect(wrapper.find('.coach-tip').exists()).toBe(false)
  })

  it('超时自动消失（6s）', async () => {
    vi.useFakeTimers()
    try {
      const wrapper = mount(CoachTip, mountOptions)
      const exposed = wrapper.vm as unknown as Exposed
      void exposed.show()
      vi.advanceTimersByTime(6000)
      await nextTick()
      expect(wrapper.find('.coach-tip').exists()).toBe(false)
    }
    finally {
      vi.useRealTimers()
    }
  })
})
