import { onMessage } from 'webext-bridge/content-script'
import { collectError } from '../logic/errorCollector'
import { gotoVideoTimestamp, jumpVideoBack, saveVideoMark } from './videoMarker'
import { videoJumpHistory } from './videoJumpHistory'
import { initMarkTrack, refreshMarkTrack, startVideoDiscovery } from './markTrack'
import { startPlaybackReporter } from './playbackReporter'
import { showScreenshotPreview, showAnalysisSelector, hideAnalysisSelector } from './uiManager'
import { isPageBlacklisted, settings, settingsReady } from '~/logic/settings'
import '../styles'

window.addEventListener('error', event => collectError(event.error, 'content'))
window.addEventListener('unhandledrejection', event => collectError(event.reason, 'content'))

/* eslint-disable no-console */
console.log('[VideoMark] CONTENT SCRIPT LOADED AT TOP LEVEL')

// ── Simple initialization ──
async function initialize() {
  console.log('[ContentScript] Initializing VideoMark...')
  try {
    await settingsReady
    console.log('[ContentScript] Settings ready.')
    if (isPageBlacklisted(window.location.href, settings.value.blacklist)) {
      console.log('[ContentScript] Page is blacklisted, skipping.')
      return
    }
    // 启动标记轨道
    await initMarkTrack()
    // 如果初始化时没找到视频（SPA 场景），启动发现模式持续监听
    startVideoDiscovery()
    // 启动播放位置上报（供侧边栏时间轴播放头）
    startPlaybackReporter()
    console.log('[ContentScript] Initialization complete.')
  }
  catch (e) {
    console.error('[ContentScript] Initialization failed:', e)
  }
}

initialize()

// ── Video Mark Message Handlers ──
async function handleVideoMarkCommand(skipPopup: boolean) {
  await settingsReady
  if (isPageBlacklisted(window.location.href, settings.value.blacklist)) {
    console.log('[ContentScript] Page is blacklisted, skipping video mark.')
    return { success: false, message: '当前页面在黑名单中' }
  }
  const result = await saveVideoMark({ skipPopup })
  if (result.success) {
    // 标记成功后刷新轨道
    await refreshMarkTrack().catch(() => {})
  }
  return result
}

onMessage('mark-video-timestamp', async () => {
  console.log('[ContentScript] Received mark-video-timestamp command')
  return handleVideoMarkCommand(false)
})

onMessage('quick-video-mark', async () => {
  console.log('[ContentScript] Received quick-video-mark command (silent)')
  return handleVideoMarkCommand(true)
})

onMessage('analysis-mode', async () => {
  console.log('[ContentScript] Received analysis-mode command')
  await settingsReady
  if (isPageBlacklisted(window.location.href, settings.value.blacklist)) {
    console.log('[ContentScript] Page is blacklisted, skipping analysis mode.')
    return { success: false, message: '当前页面在黑名单中' }
  }

  // toggle 语义：已打开则关闭，否则呼出（打标成功后刷新标记轨道）
  const isOpen = document.getElementById('videomark-analysis-selector-container')
  if (isOpen) {
    hideAnalysisSelector()
    return { success: true, message: 'closed' }
  }
  showAnalysisSelector({ onMarked: () => refreshMarkTrack().catch(() => {}) })
  return { success: true, message: 'opened' }
})

onMessage('goto-video-mark', ({ data }) => {
  const markData = data as { timestamp: number, isLive: boolean }
  const { timestamp, isLive } = markData
  if (isLive) {
    console.log('[ContentScript] Live stream mark cannot jump to timestamp')
    // 直播不入跳转历史栈（无固定时间轴，Spec: 2026-12-20-jump-back-history）
    return { success: false, depth: videoJumpHistory.depth, message: '直播内容无法跳转回历史时间点' }
  }
  const success = gotoVideoTimestamp(timestamp)
  // 返回入栈后的历史深度，侧边栏借此无竞态地刷新「返回」按钮状态
  return { success, depth: videoJumpHistory.depth, message: success ? undefined : '未找到视频元素或跳转失败' }
})

onMessage('video-jump-back', () => {
  console.log('[ContentScript] Received video-jump-back')
  return jumpVideoBack()
})

onMessage('get-video-jump-depth', () => {
  return { depth: videoJumpHistory.depth }
})

onMessage('refresh-mark-track', async () => {
  console.log('[ContentScript] Received refresh-mark-track')
  await refreshMarkTrack().catch(() => {})
  return { success: true }
})

onMessage<{ mark: any }>('show-screenshot-preview', ({ data }) => {
  console.log('[ContentScript] Received show-screenshot-preview')
  try {
    showScreenshotPreview(data.mark)
    return { success: true }
  }
  catch (error) {
    console.error('[ContentScript] Failed to show screenshot preview:', error)
    return { success: false, message: (error as Error).message }
  }
})
