<script setup lang="ts">
import { onUnmounted, ref } from 'vue'
import browser from 'webextension-polyfill'
import { getMaxZIndex } from '../../logic/dom'

/**
 * 首次引导浮层（Coach Tip）：一次性提示「静默标记 + 侧边栏整理」核心心智。
 * Spec: docs/superpowers/specs/2026-12-20-coach-tip-design.md（视频语义适配）
 *
 * 与母库差异：视频场景锚定不可靠（播放器形态多样/全屏切换），故固定顶部居中，
 * 不做智能定位；纯提示零交互 pointer-events-none，点击穿透宿主页。
 * 消失三通道（组件自管理，宿主零侵入）：6s 超时 / 任意 mousedown / 页面滚动。
 */
const DISMISS_TIMEOUT_MS = 6000

const visible = ref(false)
const zIndex = ref(0)
const quickShortcut = ref('')

let dismissTimer = 0

function dismiss() {
  hide()
}

async function show() {
  // 重复 show()（未先 hide）时清掉旧定时器，避免孤儿定时器在原 6s 截止点提前隐藏
  clearTimeout(dismissTimer)
  zIndex.value = getMaxZIndex() + 100
  visible.value = true

  browser.commands?.getAll?.()
    .then((commands) => {
      if (!visible.value)
        return
      quickShortcut.value = commands.find(c => c.name === 'quick-video-mark')?.shortcut ?? ''
    })
    .catch(() => {})

  window.addEventListener('mousedown', dismiss, true)
  window.addEventListener('scroll', dismiss, true)
  dismissTimer = window.setTimeout(dismiss, DISMISS_TIMEOUT_MS)
}

function hide() {
  clearTimeout(dismissTimer)
  window.removeEventListener('mousedown', dismiss, true)
  window.removeEventListener('scroll', dismiss, true)
  visible.value = false
}

onUnmounted(hide)

defineExpose({ show, hide })
</script>

<template>
  <Transition name="coach-tip-pop">
    <div
      v-if="visible"
      class="coach-tip fixed top-[16px] left-1/2 -translate-x-1/2 pointer-events-none select-none rounded-md border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 px-[14px] py-[8px] font-sans text-[12px] text-neutral-600 dark:text-neutral-300 shadow-xl whitespace-nowrap"
      :style="{ zIndex }"
    >
      <span>已标记 ✓ 继续观看，稍后在侧边栏打标签整理</span>
      <template v-if="quickShortcut">
        <span class="mx-[6px] text-neutral-300 dark:text-neutral-600">·</span>
        <kbd class="rounded-[4px] border border-amber-300 bg-amber-100 px-[6px] py-[2px] font-mono text-[12px] text-amber-800 dark:border-amber-700 dark:bg-amber-900/40 dark:text-amber-300">{{ quickShortcut }}</kbd>
        <span>静默标记不打断观看</span>
      </template>
    </div>
  </Transition>
</template>

<style scoped>
.coach-tip-pop-leave-active {
  transition: opacity 100ms ease-in, transform 100ms ease-in;
}
.coach-tip-pop-leave-to {
  opacity: 0;
  transform: translateX(-50%) scale(0.96) translateY(4px);
}
</style>
