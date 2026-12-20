import { onMounted, onUnmounted, ref } from 'vue'
import { sendMessage } from 'webext-bridge/options'
import browser from 'webextension-polyfill'

/**
 * 跳转历史回退（视频语义）：查询/驱动当前活动标签页的 currentTime 跳转栈。
 * 栈的真实数据源在 content script（播放位置无法脱离页面存在），此处仅持有深度镜像。
 */
export function useJumpBack() {
  const depth = ref(0)

  async function getActiveTabId(): Promise<number | undefined> {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true })
    return tab?.id
  }

  async function refreshDepth() {
    const tabId = await getActiveTabId()
    if (!tabId) {
      depth.value = 0
      return
    }
    try {
      const res = await sendMessage('get-video-jump-depth', {}, { context: 'content-script', tabId })
      depth.value = (res as any)?.depth ?? 0
    }
    catch {
      // content script 未注入的页面（设置页/商店页等）不可达，视为无历史
      depth.value = 0
    }
  }

  async function jumpBack() {
    const tabId = await getActiveTabId()
    if (!tabId)
      return
    try {
      const res = await sendMessage('video-jump-back', {}, { context: 'content-script', tabId })
      depth.value = (res as any)?.depth ?? 0
    }
    catch {
      depth.value = 0
    }
  }

  function handleTabActivated() {
    refreshDepth()
  }

  onMounted(() => {
    refreshDepth()
    browser.tabs.onActivated.addListener(handleTabActivated)
  })

  onUnmounted(() => {
    browser.tabs.onActivated.removeListener(handleTabActivated)
  })

  return {
    depth,
    jumpBack,
    refreshDepth,
  }
}
