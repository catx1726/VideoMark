<script setup lang="ts">
import { computed, ref, toRaw } from 'vue'
import { sendMessage } from 'webext-bridge/options'
import browser from 'webextension-polyfill'
import { useScreenshotUrl } from '../composables/useScreenshotUrl'
import { marksByUrl, tagsMetadata } from '~/logic/storage'
import { isManualShot } from '~/logic/shotCard'
import type { ShotCard } from '~/logic/shotCard'
import { Z_LAYERS } from '~/logic/layers'
import type { Mark } from '~/logic/storage'

/**
 * 镜头卡（Analysis Mode 侧边栏渲染，Spec: 2026-12-20-analysis-mode-design）
 * 时间范围内多维打点聚合展示：时间范围跳转 + 截图 + 细目 chips + 聚合备注
 * 卡级操作：合并为镜头（固定手动组）/ 解散镜头；打点级操作：拆出
 * 存储更新走既有 update-mark-details 通道 + marksByUrl 本地突变（与 useMarkActions 同模式）
 */
const props = defineProps<{
  card: ShotCard
}>()

const emit = defineEmits<{
  (e: 'goto', mark: Mark): void
}>()

const menuOpen = ref(false)

const manual = computed(() => isManualShot(props.card))
const multi = computed(() => props.card.marks.length > 1)

function fmt(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0)
    return '--:--'
  const hrs = Math.floor(seconds / 3600)
  const mins = Math.floor((seconds % 3600) / 60)
  const secs = Math.floor(seconds % 60)
  const pad = (n: number) => n.toString().padStart(2, '0')
  if (hrs > 0)
    return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`
  return `${pad(mins)}:${pad(secs)}`
}

const rangeLabel = computed(() => {
  const card = props.card
  return card.endTime > card.startTime ? `${fmt(card.startTime)} – ${fmt(card.endTime)}` : fmt(card.startTime)
})

const stripeColor = computed(() => {
  const firstDomain = tagsMetadata.value[props.card.domains[0]]
  return firstDomain?.color || '#F59E0B'
})

const itemChips = computed(() => props.card.items
  .map(id => tagsMetadata.value[id])
  .filter(Boolean),
)

// 截图：首个带截图的打点（组件按卡 id+成员数作 key，成员变化即重建实例重拉）
const screenshotMark = computed(() => props.card.marks.find(m => m.screenshotId || m.screenshot))
const { url: screenshotUrl, el: screenshotEl } = useScreenshotUrl(screenshotMark.value ?? {})
const previewImage = ref<string | null>(null)

/**
 * 截图预览（与 MarkItem.handleScreenshotClick 同语义）：
 * 当前窗口有该视频页标签 → 转发 show-screenshot-preview 在视频页面弹大图；
 * 否则降级在侧边栏内 overlay。非按图片大小判断。
 */
async function handleScreenshotClick() {
  try {
    const allTabs = await browser.tabs.query({ currentWindow: true })
    const tab = allTabs.find((t) => {
      if (!t.url)
        return false
      try {
        const cardUrl = new URL(props.card.url)
        const tabUrl = new URL(t.url)
        return cardUrl.origin + cardUrl.pathname === tabUrl.origin + tabUrl.pathname
      }
      catch {
        return false
      }
    })

    if (tab?.id && screenshotMark.value) {
      await sendMessage('show-screenshot-preview', { mark: toRaw(screenshotMark.value) }, { context: 'content-script', tabId: tab.id })
    }
    else {
      previewImage.value = screenshotUrl.value ?? null
    }
  }
  catch {
    previewImage.value = screenshotUrl.value ?? null
  }
}

function markItemNames(mark: Mark) {
  return (mark.tags ?? [])
    .map(id => tagsMetadata.value[id])
    .filter(tag => tag?.parentId)
    .map(tag => tag.name)
}

/** 卡头跳转用合成标记：复用既有 goto-mark 事件链（jump history/depth 状态保持一致） */
function syntheticGotoMark(timestamp: number): Mark {
  return {
    id: props.card.id,
    url: props.card.url,
    text: fmt(timestamp),
    note: '',
    color: stripeColor.value,
    createdAt: 0,
    type: 'video',
    timestamp,
    isLive: false,
  }
}

function localUpdate(mark: Mark, updates: Partial<Mark>) {
  const target = marksByUrl.value[mark.url]?.find(m => m.id === mark.id)
  if (target)
    Object.assign(target, updates)
  sendMessage('update-mark-details', { url: mark.url, id: mark.id, ...updates }, 'background')
}

async function mergeShot() {
  menuOpen.value = false
  const groupId = `shotgrp-${Date.now()}`
  for (const mark of props.card.marks) {
    localUpdate(mark, { shotGroupId: groupId, shotExcluded: undefined })
  }
}

async function dissolveShot() {
  menuOpen.value = false
  for (const mark of props.card.marks) {
    localUpdate(mark, { shotGroupId: undefined })
  }
}

async function splitMark(mark: Mark) {
  if (manual.value)
    localUpdate(mark, { shotGroupId: undefined })
  else
    localUpdate(mark, { shotExcluded: true })
}
</script>

<template>
  <div
    class="group relative flex gap-3 rounded-md border p-3 transition-colors"
    :class="manual
      ? 'border-amber-300 bg-amber-50/60 dark:border-amber-700 dark:bg-amber-900/20'
      : 'border-neutral-200 bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-800/60'"
  >
    <!-- 左侧颜色条（取首个域色） -->
    <div class="w-1 flex-shrink-0 rounded-full self-stretch" :style="{ backgroundColor: stripeColor }" />

    <div class="min-w-0 flex-1 flex flex-col gap-2">
      <!-- 头部：时间范围 + 计数 + 菜单 -->
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2 min-w-0">
          <button
            class="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-semibold text-white flex-shrink-0 transition-transform hover:scale-105"
            :style="{ backgroundColor: stripeColor }"
            title="跳转到镜头起点"
            @click="emit('goto', syntheticGotoMark(card.startTime))"
          >
            <svg xmlns="http://www.w3.org/2000/svg" class="h-3 w-3" viewBox="0 0 20 20" fill="currentColor">
              <path fill-rule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM9.555 7.168A1 1 0 008 8v4a1 1 0 001.555.832l3-2a1 1 0 000-1.664l-3-2z" clip-rule="evenodd" />
            </svg>
            🎯 {{ rangeLabel }}
          </button>
          <span v-if="multi" class="text-[11px] text-neutral-400 dark:text-neutral-500 flex-shrink-0">{{ card.marks.length }} 打点</span>
          <span v-if="manual" class="rounded bg-amber-200 dark:bg-amber-800 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-200 flex-shrink-0">镜头</span>
        </div>

        <div class="relative flex-shrink-0">
          <button
            class="text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300 rounded-full p-1 opacity-0 group-hover:opacity-100 transition-opacity"
            @click.stop="menuOpen = !menuOpen"
          >
            <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
              <path d="M10 6a2 2 0 110-4 2 2 0 010 4zM10 12a2 2 0 110-4 2 2 0 010 4zM10 18a2 2 0 110-4 2 2 0 010 4z" />
            </svg>
          </button>
          <transition name="fade-scale">
            <div
              v-if="menuOpen"
              class="bg-white border-neutral-200 dark:bg-neutral-700 dark:border-neutral-600 absolute right-0 mt-1 w-36 rounded-md border"
              :style="{ zIndex: Z_LAYERS.menuElevated }"
              @click.stop
            >
              <div class="py-1">
                <button
                  v-if="!manual"
                  class="text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-600 flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm"
                  @click="mergeShot"
                >
                  合并为镜头
                </button>
                <button
                  v-else
                  class="text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-600 flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm"
                  @click="dissolveShot"
                >
                  解散镜头
                </button>
              </div>
            </div>
          </transition>
        </div>
      </div>

      <!-- 细目 chips -->
      <div v-if="itemChips.length" class="flex flex-wrap gap-1">
        <span
          v-for="tag in itemChips"
          :key="tag.id"
          class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium"
          :style="{ backgroundColor: `${tag.color}22`, color: tag.color }"
        >{{ tag.name }}</span>
      </div>

      <!-- 截图（首个带截图的打点，进入视口才拉 IDB；点击 → 视频页大图，降级侧边栏 overlay） -->
      <div v-if="screenshotMark" ref="screenshotEl" class="overflow-hidden rounded-md">
        <img
          v-if="screenshotUrl"
          :src="screenshotUrl"
          class="h-auto max-w-full object-contain cursor-zoom-in rounded-md"
          alt="镜头截图"
          loading="lazy"
          @click.stop="handleScreenshotClick"
        >
        <div v-else class="h-28 w-full rounded-md bg-neutral-200 dark:bg-neutral-700 animate-pulse" />
      </div>

      <!-- 聚合备注 -->
      <p v-for="(note, i) in card.notes" :key="i" class="text-neutral-500 dark:text-neutral-400 text-xs" :title="note">
        {{ note }}
      </p>

      <!-- 打点行：多维明细 + 拆出 -->
      <div v-if="multi" class="flex flex-col gap-1 border-t border-neutral-200 dark:border-neutral-700 pt-2">
        <div v-for="mark in card.marks" :key="mark.id" class="flex items-center gap-2 text-[11px]">
          <button
            class="font-mono text-neutral-500 dark:text-neutral-400 hover:text-amber-600 dark:hover:text-amber-400"
            :title="`跳转到 ${mark.text}`"
            @click="emit('goto', syntheticGotoMark(mark.timestamp ?? card.startTime))"
          >
            {{ mark.text }}
          </button>
          <span class="truncate text-neutral-400 dark:text-neutral-500">{{ markItemNames(mark).join(' · ') }}</span>
          <button
            class="ml-auto text-neutral-300 hover:text-red-500 dark:text-neutral-600 dark:hover:text-red-400 flex-shrink-0"
            :title="manual ? '移出手动镜头' : '拆出（不再自动合并）'"
            @click.stop="splitMark(mark)"
          >
            拆出
          </button>
        </div>
      </div>
    </div>

    <!-- 图片放大预览 overlay（降级路径：视频页标签未开时侧边栏内展示） -->
    <div
      v-if="previewImage"
      class="fixed inset-0 bg-black/80 flex items-center justify-center p-4"
      :style="{ zIndex: Z_LAYERS.modal }"
      @click="previewImage = null"
    >
      <img :src="previewImage" class="max-w-full max-h-full object-contain rounded" alt="预览">
    </div>
  </div>
</template>
