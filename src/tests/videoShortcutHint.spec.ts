import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import VideoMarkNotePopup from '../contentScripts/views/VideoMarkNotePopup.vue'
import { settings } from '../logic/settings'

// webextension-polyfill 顶层加载在非扩展环境抛错，且组件读 commands（默认导出）、settings 读 storage（命名导出）
const { polyfillMock } = vi.hoisted(() => ({
  polyfillMock: {
    commands: {
      getAll: vi.fn(async () => [
        { name: 'mark-video-timestamp', shortcut: 'Ctrl+Shift+L' },
        { name: 'quick-video-mark', shortcut: 'Ctrl+Shift+S' },
      ]),
    },
    storage: {
      local: {
        get: vi.fn(async () => ({})),
        set: vi.fn(),
        remove: vi.fn(),
      },
      onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
    },
  },
}))
vi.mock('webextension-polyfill', () => ({
  default: polyfillMock,
  ...polyfillMock,
}))

const mountOptions = { global: { stubs: ['transition'] } }

interface Exposed {
  show: (initialTimestamp?: string) => void
}

async function showPopup(wrapper: ReturnType<typeof mount>) {
  ;(wrapper.vm as unknown as Exposed).show('12:34')
  await nextTick()
}

describe('video popup shortcut hint（一次性快捷键提示，Spec 同母库 0a280af 哲学）', () => {
  beforeEach(() => {
    settings.value.videoShortcutHintDone = false
  })

  it('首次打开：提示行存在，键位动态读 browser.commands 真实值，且显示即置位', async () => {
    const wrapper = mount(VideoMarkNotePopup, mountOptions)
    await showPopup(wrapper)

    // browser.commands.getAll 是异步的，等微任务刷新
    await vi.waitFor(() => {
      expect(wrapper.find('.shortcut-hint').exists()).toBe(true)
    })
    const hint = wrapper.find('.shortcut-hint')
    expect(hint.text()).toContain('Ctrl+Shift+L')
    expect(hint.text()).toContain('Ctrl+Shift+S')
    expect(hint.text()).toContain('静默标记')
    expect(settings.value.videoShortcutHintDone).toBe(true)
  })

  it('已置位：提示行不存在', async () => {
    settings.value.videoShortcutHintDone = true
    const wrapper = mount(VideoMarkNotePopup, mountOptions)
    await showPopup(wrapper)
    expect(wrapper.find('.shortcut-hint').exists()).toBe(false)
    expect(settings.value.videoShortcutHintDone).toBe(true)
  })

  it('commands API 不可用时提示行降级隐藏（不阻塞弹窗）', async () => {
    const { default: browser } = await import('webextension-polyfill')
    ;(browser.commands.getAll as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('unsupported'))

    const wrapper = mount(VideoMarkNotePopup, mountOptions)
    await showPopup(wrapper)
    await vi.waitFor(() => {
      // getAll 已尝试过
      expect((browser.commands.getAll as ReturnType<typeof vi.fn>)).toHaveBeenCalled()
    })
    // 短暂等待后确认提示未显示且未阻塞弹窗本体
    await new Promise(r => setTimeout(r, 10))
    expect(wrapper.find('.shortcut-hint').exists()).toBe(false)
    expect(wrapper.find('textarea').exists()).toBe(true)
  })
})
