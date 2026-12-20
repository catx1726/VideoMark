/**
 * 视频跳转历史栈：记录「点击标记跳转播放位置」前的 currentTime，支持逐级回退。
 * 内存态、随标签页/content script 生命周期，页面刷新即清空，不做持久化。
 *
 * 与母库（MarkFlow PR #90）的滚动位置栈同构，但值为纯数值（video.currentTime），
 * 无 DOM 引用，天然免疫 SPA 容器复用导致的节点脱离问题。
 */

export const MAX_DEPTH = 50

export class VideoJumpHistoryManager {
  private stack: number[] = []

  get depth(): number {
    return this.stack.length
  }

  /**
   * 在 seek 之前调用：记录当前播放时间点。
   * 直播流（duration === Infinity / isLive 标记）不应入栈，由调用方负责 guard；
   * 非有限/负值静默忽略（防御 NaN duration 瞬时态）。
   */
  push(currentTime: number): void {
    if (!Number.isFinite(currentTime) || currentTime < 0)
      return
    this.stack.push(currentTime)
    if (this.stack.length > MAX_DEPTH)
      this.stack.shift()
  }

  /** 弹出最近的跳转时间点；栈空返回 undefined */
  pop(): number | undefined {
    return this.stack.pop()
  }

  clear(): void {
    this.stack.length = 0
  }
}

export const videoJumpHistory = new VideoJumpHistoryManager()
