import { sendMessage } from 'webext-bridge/content-script'
import { showCoachTip, showNotePopup } from './uiManager'
import { videoJumpHistory } from './videoJumpHistory'
import { shouldShowCoachTip } from '~/logic/coachTip'
import { settings } from '~/logic/settings'
import { querySelectorAllDeep } from '~/logic/dom'
import { ANALYSIS_GROUP_TITLE } from '~/logic/shotCard'
import type { Mark } from '~/logic/storage'

// 调试日志统一出口：仅 douyin 调试域输出（单点 eslint-disable，符合日志标准的集中式副作用管理）
const IS_DEBUG_HOST = location.hostname.includes('douyin.com') || location.hostname.includes('iesdouyin.com')
function debugLog(...args: unknown[]) {
  if (IS_DEBUG_HOST) {
    // eslint-disable-next-line no-console
    console.log(...args)
  }
}

export interface VideoInfo {
  currentTime: number
  duration: number | undefined
  src: string
  isLive: boolean
  platform: string
}

// 缓存上次找到的视频和 iframe 映射，避免每次都重新遍历
let cachedVideo: HTMLVideoElement | null = null
let cachedVideoTime = 0
const VIDEO_CACHE_TTL = 2000 // 2秒内复用缓存

/**
 * 查找页面中最可能的主视频元素
 * 策略：可见的、尺寸最大的、正在播放的 video 元素优先
 * 支持 iframe 穿透和 Shadow DOM
 */
export function findActiveVideo(): HTMLVideoElement | null {
  // 如果缓存的视频还在有效期内且仍然有效，直接返回
  if (cachedVideo && Date.now() - cachedVideoTime < VIDEO_CACHE_TTL) {
    const rect = cachedVideo.getBoundingClientRect()
    if (rect.width >= 50 && rect.height >= 50) {
      return cachedVideo
    }
  }

  debugLog('[VideoMarker] Searching for video elements...')

  // 1. 当前页面搜索（含 Shadow DOM）
  const allVideos = querySelectorAllDeep('video') as unknown as HTMLVideoElement[]
  debugLog(`[VideoMarker] Found ${allVideos.length} video elements in main document (with Shadow DOM)`)
  allVideos.forEach((v, i) => {
    const rect = v.getBoundingClientRect()
    debugLog(`[VideoMarker] Video ${i}: ${rect.width}x${rect.height}, paused=${v.paused}, currentTime=${v.currentTime}, src=${v.currentSrc?.substring(0, 50)}`)
  })

  // 2. 同时搜索所有 iframe 中的视频
  const iframes = document.querySelectorAll('iframe')
  debugLog(`[VideoMarker] Found ${iframes.length} iframes`)

  for (const iframe of Array.from(iframes)) {
    try {
      const iframeDoc = iframe.contentDocument || iframe.contentWindow?.document
      if (iframeDoc) {
        const iframeVideos = iframeDoc.querySelectorAll('video')
        if (iframeVideos.length > 0)
          debugLog(`[VideoMarker] Found ${iframeVideos.length} videos in iframe`)
        iframeVideos.forEach(v => allVideos.push(v as HTMLVideoElement))
      }
    }
    catch {
      debugLog('[VideoMarker] Cross-origin iframe skipped')
    }
  }

  const candidates: HTMLVideoElement[] = []

  for (const video of Array.from(allVideos)) {
    const rect = video.getBoundingClientRect()
    const style = window.getComputedStyle(video)

    // 抖音等 SPA 平台：视频加载过程中 rect.height 可能为 0，但 videoHeight 已有值
    const hasValidRect = rect.width >= 50 && rect.height >= 50
    const hasValidVideoSize = video.videoWidth >= 50 && video.videoHeight >= 50
    const isActuallyVisible = style.display !== 'none' && style.visibility !== 'hidden'

    if (!hasValidRect && !hasValidVideoSize) {
      debugLog(`[VideoMarker] Video rejected: too small (rect=${rect.width}x${rect.height}, video=${video.videoWidth}x${video.videoHeight})`)
      continue
    }
    if (!isActuallyVisible) {
      debugLog(`[VideoMarker] Video rejected: hidden (display=${style.display}, visibility=${style.visibility})`)
      continue
    }

    candidates.push(video)
  }

  debugLog(`[VideoMarker] Total candidates after filtering: ${candidates.length}`)

  if (candidates.length === 0) {
    // 平台特殊处理：尝试通过已知选择器查找
    const hostname = location.hostname
    if (hostname.includes('bilibili.com')) {
      const bilibiliSelectors = [
        '.live-player video',
        '#live-player video',
        '.player-video video',
        '[class*="player"] video',
        'video[src*="live"]',
      ]
      for (const selector of bilibiliSelectors) {
        const video = document.querySelector(selector) as HTMLVideoElement
        if (video) {
          cachedVideo = video
          cachedVideoTime = Date.now()
          return video
        }
      }
    }

    // 抖音特殊处理
    if (hostname.includes('douyin.com') || hostname.includes('iesdouyin.com')) {
      debugLog('[VideoMarker] Trying douyin-specific selectors...')
      const douyinSelectors = [
        'video',
        'xg-video video',
        '.xgplayer video',
        '[class*="player"] video',
        'video[playsinline]',
        'video[webkit-playsinline]',
      ]
      for (const selector of douyinSelectors) {
        try {
          const video = document.querySelector(selector) as HTMLVideoElement
          if (video) {
            const rect = video.getBoundingClientRect()
            debugLog(`[VideoMarker] Found video via selector "${selector}": ${rect.width}x${rect.height}`)
            if (rect.width >= 50 && rect.height >= 50) {
              cachedVideo = video
              cachedVideoTime = Date.now()
              return video
            }
          }
        }
        catch {
          // 忽略选择器错误
        }
      }

      // 如果还是没找到，尝试更激进的策略：找任何 video 元素，不管可见性
      debugLog('[VideoMarker] Trying aggressive search...')
      const allVideosAggressive = document.querySelectorAll('video')
      if (allVideosAggressive.length > 0) {
        const video = allVideosAggressive[0]
        debugLog(`[VideoMarker] Using first video element found: ${video.videoWidth}x${video.videoHeight}`)
        cachedVideo = video
        cachedVideoTime = Date.now()
        return video
      }
    }
    return null
  }

  if (candidates.length === 1) {
    cachedVideo = candidates[0]
    cachedVideoTime = Date.now()
    return candidates[0]
  }

  // 多视频时按优先级排序
  candidates.sort((a, b) => {
    const aRect = a.getBoundingClientRect()
    const bRect = b.getBoundingClientRect()
    const aArea = aRect.width * aRect.height
    const bArea = bRect.width * bRect.height

    // 正在播放的优先
    if (!a.paused && b.paused)
      return -1
    if (a.paused && !b.paused)
      return 1

    // 更大的优先
    if (aArea !== bArea)
      return bArea - aArea

    // currentTime > 0 的优先（说明用户已经开始看了）
    if (a.currentTime > 0 && b.currentTime === 0)
      return -1
    if (a.currentTime === 0 && b.currentTime > 0)
      return 1

    return 0
  })

  cachedVideo = candidates[0]
  cachedVideoTime = Date.now()
  return candidates[0]
}

/**
 * 检测当前是否处于全屏状态
 */
function isFullscreen(): boolean {
  return !!(
    document.fullscreenElement
    || (document as any).webkitFullscreenElement
    || (document as any).mozFullScreenElement
    || (document as any).msFullscreenElement
  )
}

/**
 * 检测当前视频平台
 */
export function detectPlatform(): string {
  const hostname = location.hostname
  if (hostname.includes('youtube.com') || hostname.includes('youtu.be'))
    return 'youtube'
  if (hostname.includes('bilibili.com'))
    return 'bilibili'
  if (hostname.includes('twitch.tv'))
    return 'twitch'
  if (hostname.includes('douyin.com'))
    return 'douyin'
  if (hostname.includes('ixigua.com'))
    return 'ixigua'
  if (hostname.includes('vimeo.com'))
    return 'vimeo'
  if (hostname.includes('netflix.com'))
    return 'netflix'
  if (hostname.includes('disneyplus.com'))
    return 'disneyplus'
  return 'generic'
}

/**
 * 检测当前视频是否为直播
 * 多层策略：视频属性 → URL 特征 → 平台 DOM 特征
 *
 * 核心原则：duration 是最可靠的指标。只有在明确证据下才判定为直播。
 */
export function detectLiveStream(video: HTMLVideoElement): boolean {
  // 1. 视频属性层面 —— 最可靠的指标
  if (video.duration === Infinity)
    return true // 明确的直播流

  if (Number.isFinite(video.duration) && video.duration > 0) {
    if (video.duration > 86400)
      return true // 超过24小时的 DVR 窗口
    return false // 明确的点播视频（有有效 duration）
  }

  // duration 是 NaN 或 0：视频可能还没加载 metadata，不能仅凭此判定直播
  // 继续用其他指标判断

  // 2. URL 特征层面
  const src = video.currentSrc || video.src || ''
  if (src.includes('.m3u8') && !src.includes('vod'))
    return true
  if (src.includes('.mpd') && !src.includes('vod'))
    return true

  // 3. 平台 DOM 特征层面（限制在播放器区域内，避免匹配侧边栏推荐等无关元素）
  const hostname = location.hostname
  const playerArea = document.querySelector('#movie_player, #player, .html5-video-player, .live-player, .player-wrap') || document.body

  if (hostname.includes('youtube.com')) {
    // YouTube 直播需要多个特征同时存在（避免 Premiere 等误判）
    const hasLiveBadge = !!playerArea.querySelector('.ytp-live-badge')
    const hasLiveButton = !!playerArea.querySelector('.ytp-live')
    const hasLiveDot = !!playerArea.querySelector('.ytp-live-badge ~ .ytp-live-dot, .ytp-live-dot')
    // 至少两个特征同时存在才判定为直播（提高置信度）
    const liveSignals = [hasLiveBadge, hasLiveButton, hasLiveDot].filter(Boolean).length
    if (liveSignals >= 2)
      return true
    // 如果视频已加载但 duration 仍为 0，且有一个直播特征 → 可能是直播
    if (video.readyState >= HTMLMediaElement.HAVE_METADATA && video.duration === 0 && hasLiveBadge)
      return true
  }
  if (hostname.includes('bilibili.com')) {
    if (playerArea.querySelector('.live-player'))
      return true
    if (playerArea.querySelector('.web-player-icon-live'))
      return true
  }
  if (hostname.includes('twitch.tv')) {
    if (playerArea.querySelector('.live-indicator'))
      return true
  }
  if (hostname.includes('douyin.com')) {
    if (playerArea.querySelector('.living-icon'))
      return true
  }

  // 4. 保守默认：不确定时假设为点播（避免误伤正常视频）
  return false
}

/**
 * 使用 Canvas 截取视频当前帧，生成缩略图
 * @returns base64 JPEG data URL 或 undefined（如果失败）
 */
export function captureScreenshot(video: HTMLVideoElement): string | undefined {
  try {
    const canvas = document.createElement('canvas')
    const aspectRatio = video.videoWidth / video.videoHeight

    const maxW = settings.value.screenshotWidth || 320
    const maxH = settings.value.screenshotHeight || 180
    const quality = settings.value.screenshotQuality ?? 0.5

    let width = maxW
    let height = maxH

    if (aspectRatio > maxW / maxH) {
      height = Math.round(width / aspectRatio)
    }
    else {
      width = Math.round(height * aspectRatio)
    }

    canvas.width = width
    canvas.height = height

    const ctx = canvas.getContext('2d')
    if (!ctx)
      return undefined

    ctx.drawImage(video, 0, 0, width, height)

    // 尝试导出，如果视频受 CORS 限制会抛出 SecurityError
    return canvas.toDataURL('image/jpeg', quality)
  }
  catch (error) {
    console.warn('[VideoMarker] Screenshot failed (likely CORS):', error)
    return undefined
  }
}

/**
 * 将秒数格式化为 MM:SS 或 HH:MM:SS
 */
export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0)
    return '--:--'
  const hrs = Math.floor(seconds / 3600)
  const mins = Math.floor((seconds % 3600) / 60)
  const secs = Math.floor(seconds % 60)

  const pad = (n: number) => n.toString().padStart(2, '0')

  if (hrs > 0) {
    return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`
  }
  return `${pad(mins)}:${pad(secs)}`
}

/**
 * 获取视频有效 duration（支持 seekable/buffered 兜底）
 */
function getVideoDuration(video: HTMLVideoElement): number | undefined {
  if (Number.isFinite(video.duration) && video.duration > 0)
    return video.duration

  try {
    if (video.seekable && video.seekable.length > 0) {
      const end = video.seekable.end(video.seekable.length - 1)
      if (Number.isFinite(end) && end > 0)
        return end
    }
  }
  catch {}

  try {
    if (video.buffered && video.buffered.length > 0) {
      const end = video.buffered.end(video.buffered.length - 1)
      if (Number.isFinite(end) && end > 0)
        return end
    }
  }
  catch {}

  return undefined
}

/**
 * 获取视频信息
 */
export function getVideoInfo(video: HTMLVideoElement): VideoInfo {
  return {
    currentTime: video.currentTime,
    duration: getVideoDuration(video),
    src: video.currentSrc || video.src || '',
    isLive: detectLiveStream(video),
    platform: detectPlatform(),
  }
}

/**
 * 创建视频标记数据对象
 *
 * 截图以 `screenshotDataUrl`（仅存在于消息传输中）交给 background，
 * 由 background 转存 IndexedDB Blob 后回填 screenshotId——
 * content script 严禁直接写扩展 IndexedDB（其 IDB 属于页面 origin）。
 */
export async function createVideoMark(video: HTMLVideoElement, options?: { tags?: string[] }): Promise<Mark> {
  const info = getVideoInfo(video)
  const platform = detectPlatform()
  const isLive = info.isLive
  const isAnalysisMark = !!options?.tags?.length

  // 决定是否需要截图
  const shouldScreenshot = isLive
    ? true
    : settings.value.screenshotStrategy === 'always'

  let screenshot: string | undefined
  if (shouldScreenshot && settings.value.screenshotStrategy !== 'never') {
    screenshot = captureScreenshot(video)
  }

  const uniqueId = `vm-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`
  const formattedTime = formatTime(info.currentTime)

  return {
    id: uniqueId,
    url: window.location.href,
    text: formattedTime,
    note: '',
    color: settings.value.videoMarkColor || '#F59E0B',
    createdAt: Date.now(),
    title: document.title,
    domIndex: Math.round(info.currentTime * 1000), // 用于按时间排序
    tags: options?.tags?.length ? options.tags : ['inbox'],
    contextTitle: isAnalysisMark ? ANALYSIS_GROUP_TITLE : '🎬 视频标记',
    contextLevel: 7,
    contextSelector: 'body',
    contextOrder: -1,
    surroundingSnippet: isAnalysisMark ? `镜头拆解 @ ${formattedTime}` : `视频标记 @ ${formattedTime}`,

    type: 'video',
    timestamp: info.currentTime,
    duration: info.duration,
    isLive,
    platform,
    videoSrc: info.src,
    screenshotDataUrl: screenshot,
  }
}

/**
 * 等待视频加载 metadata 且 duration 有效（带超时）
 * 直播流（duration === Infinity）直接通过，不需要等待
 */
function waitForVideoMetadata(video: HTMLVideoElement, timeoutMs = 5000): Promise<void> {
  return new Promise((resolve) => {
    // 直播流直接通过
    if (video.duration === Infinity) {
      resolve()
      return
    }

    // 点播视频需要等待有效的 duration
    if (video.readyState >= HTMLMediaElement.HAVE_METADATA
      && Number.isFinite(video.duration)
      && video.duration > 0) {
      resolve()
      return
    }

    let timer: ReturnType<typeof setTimeout>

    function cleanup() {
      clearTimeout(timer)
      video.removeEventListener('loadedmetadata', onReady)
      video.removeEventListener('durationchange', onReady)
      video.removeEventListener('error', onError)
    }

    function onReady() {
      // 直播流直接通过
      if (video.duration === Infinity) {
        cleanup()
        resolve()
        return
      }

      if (video.readyState >= HTMLMediaElement.HAVE_METADATA
        && Number.isFinite(video.duration)
        && video.duration > 0) {
        cleanup()
        resolve()
      }
    }

    function onError() {
      cleanup()
      resolve()
    }

    timer = setTimeout(() => {
      cleanup()
      resolve()
    }, timeoutMs)

    video.addEventListener('loadedmetadata', onReady)
    video.addEventListener('durationchange', onReady)
    video.addEventListener('error', onError)
  })
}

// 防抖：防止短时间内重复标记
let isMarking = false

/**
 * 保存视频标记
 * 查找主视频 → 等待加载 → 创建标记 → 发送给 background
 */
export async function saveVideoMark(options?: { skipPopup?: boolean }): Promise<{ success: boolean, message?: string }> {
  // 防抖检查
  if (isMarking) {
    console.warn('[VideoMarker] Already processing a mark, skipping')
    return { success: false, message: '正在处理上一个标记...' }
  }

  isMarking = true

  try {
    const video = findActiveVideo()
    if (!video) {
      console.warn('[VideoMarker] No active video found on page')
      return { success: false, message: '页面上未检测到视频' }
    }

    // 如果视频还没加载完，等一下（避免 NaN duration 导致误判直播）
    await waitForVideoMetadata(video, 1000)

    const mark = await createVideoMark(video)
    const result = await sendMessage('add-mark', mark, 'background')

    if (result && (result as any).success === false) {
      console.error('[VideoMarker] Failed to save mark:', (result as any)?.error)
      return { success: false, message: (result as any)?.error || '保存失败' }
    }

    // 显示一个短暂的视觉反馈（可选：Toast 或页面内提示）
    showFeedbackToast(`已标记: ${mark.text}${mark.isLive ? ' (直播)' : ''}`)

    // 根据配置决定是否弹出备注框（静默快速标记强制跳过）
    const strategy = settings.value.notePopupStrategy || 'always'
    const shouldSkipPopup = options?.skipPopup || strategy === 'never' || (strategy === 'skip-fullscreen' && isFullscreen())

    // Coach Tip：首次成功标记时一次性引导（静默标记视为已学会，Spec: 2026-12-20-coach-tip-design）
    if (shouldShowCoachTip({ markSucceeded: true, isSilentMark: shouldSkipPopup, coachTipDone: settings.value.coachTipDone })) {
      settings.value.coachTipDone = true
      showCoachTip()
    }
    else if (shouldSkipPopup && !settings.value.coachTipDone) {
      // 静默标记 = 学会即标记，不展示引导但置位
      settings.value.coachTipDone = true
    }

    if (!shouldSkipPopup) {
      showNotePopup(mark, async (note: string) => {
        if (note && note.trim()) {
          try {
            await sendMessage('update-mark-details', {
              url: mark.url,
              id: mark.id,
              note: note.trim(),
            }, 'background')
            showFeedbackToast('备注已保存')
          }
          catch (error) {
            console.error('[VideoMarker] Failed to save note:', error)
            showFeedbackToast('备注保存失败')
          }
        }
      })
    }

    return { success: true }
  }
  catch (error) {
    console.error('[VideoMarker] Error saving video mark:', error)
    return { success: false, message: (error as Error).message }
  }
  finally {
    // 500ms 后重置防抖标志，防止按键抖动导致多次触发
    setTimeout(() => {
      isMarking = false
    }, 500)
  }
}

/**
 * 跳转到视频标记的时间点（seek 前自动捕获当前播放位置入跳转历史栈）
 */
export function gotoVideoTimestamp(timestamp: number): boolean {
  const video = findActiveVideo()
  if (!video) {
    console.warn('[VideoMarker] No video found for goto')
    return false
  }

  try {
    videoJumpHistory.push(video.currentTime)
    video.currentTime = timestamp
    video.play().catch(() => {})
    return true
  }
  catch (error) {
    console.error('[VideoMarker] Failed to set video time:', error)
    return false
  }
}

/**
 * 跳转历史回退：弹出栈顶播放位置并恢复（「返回」本身不入栈）
 */
export function jumpVideoBack(): { success: boolean, depth: number, message?: string } {
  const video = findActiveVideo()
  if (!video)
    return { success: false, depth: videoJumpHistory.depth, message: '页面上未检测到视频' }

  const jumpPoint = videoJumpHistory.pop()
  if (jumpPoint === undefined)
    return { success: false, depth: 0, message: '没有可返回的跳转历史' }

  try {
    video.currentTime = jumpPoint
    video.play().catch(() => {})
    return { success: true, depth: videoJumpHistory.depth }
  }
  catch (error) {
    console.error('[VideoMarker] Failed to restore playback position:', error)
    return { success: false, depth: videoJumpHistory.depth, message: '恢复播放位置失败' }
  }
}

/**
 * Analysis Mode 静默打标：tags 挂细目 id，强制跳过备注弹窗与引导浮层
 * 供维度选择器（AnalysisSelector）连续打标调用
 */
export async function saveAnalysisMark(itemIds: string[]): Promise<{ success: boolean, message?: string, mark?: Mark }> {
  if (!itemIds.length)
    return { success: false, message: '未选择拆解维度' }

  if (isMarking) {
    return { success: false, message: '正在处理上一个标记...' }
  }

  isMarking = true

  try {
    const video = findActiveVideo()
    if (!video)
      return { success: false, message: '页面上未检测到视频' }

    await waitForVideoMetadata(video, 1000)

    const mark = await createVideoMark(video, { tags: itemIds })
    const result = await sendMessage('add-mark', mark, 'background')

    if (result && (result as any).success === false)
      return { success: false, message: (result as any)?.error || '保存失败' }

    return { success: true, mark }
  }
  catch (error) {
    console.error('[VideoMarker] Error saving analysis mark:', error)
    return { success: false, message: (error as Error).message }
  }
  finally {
    setTimeout(() => {
      isMarking = false
    }, 500)
  }
}

/**
 * 页面内短暂显示反馈提示（导出供选择器复用同一 toast 心智）
 */
export function showFeedbackToast(message: string) {
  const toast = document.createElement('div')
  toast.textContent = message
  toast.style.cssText = `
    position: fixed;
    top: 20px;
    left: 50%;
    transform: translateX(-50%);
    background: rgba(0, 0, 0, 0.8);
    color: white;
    padding: 10px 20px;
    border-radius: 8px;
    font-size: 14px;
    z-index: 999999;
    pointer-events: none;
    transition: opacity 0.3s ease;
  `
  document.body.appendChild(toast)

  requestAnimationFrame(() => {
    setTimeout(() => {
      toast.style.opacity = '0'
      setTimeout(() => toast.remove(), 300)
    }, 1500)
  })
}
