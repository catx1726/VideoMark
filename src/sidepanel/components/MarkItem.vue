<script setup lang="ts">
import { nextTick, ref, toRaw, watch } from 'vue'
import { sendMessage } from 'webext-bridge/options'
import browser from 'webextension-polyfill'
import { MENU_HEIGHTS, shouldMenuOpenUp } from '../composables/menuPosition'
import { useScreenshotUrl } from '../composables/useScreenshotUrl'
import { Z_LAYERS } from '~/logic/layers'
import type { Mark } from '~/logic/storage'

const props = defineProps<{
  mark: Mark
  isExpanded: boolean
  isNoteExpanded: boolean
  isEditing: boolean
  activeMenu: string | null
}>()

const emit = defineEmits<{
  (e: 'goto', mark: Mark): void
  (e: 'edit', mark: Mark): void
  (e: 'save', mark: Mark, note: string): void
  (e: 'cancel'): void
  (e: 'remove', mark: Mark): void
  (e: 'copy', mark: Mark): void
  (e: 'toggleExpand', markId: string): void
  (e: 'toggleNoteExpand', markId: string): void
  (e: 'toggleMenu', markId: string): void
  (e: 'openTagPicker', mark: Mark): void
}>()

const editingNote = ref(props.mark.note)
const textareaRef = ref<HTMLTextAreaElement | null>(null)
const previewImage = ref<string | null>(null)

// 截图展示统一走 Blob/IDB 适配层：进入视口才拉取，避免大列表一次性解析
const { url: screenshotUrl, el: screenshotEl } = useScreenshotUrl(props.mark)

watch(() => props.isEditing, async (newVal) => {
  if (newVal) {
    editingNote.value = props.mark.note
    await nextTick()
    textareaRef.value?.focus()
  }
})

function handleSave() {
  emit('save', props.mark, editingNote.value)
}

// --- 菜单翻向：底部空间不足时向上弹出，避免被固定底栏/视口底边截断 ---
const menuOpensUp = ref(false)

function onMenuClick(e: MouseEvent) {
  menuOpensUp.value = shouldMenuOpenUp(e, MENU_HEIGHTS.mark)
  emit('toggleMenu', props.mark.id)
}

function formatDuration(seconds: number): string {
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

async function handleScreenshotClick() {
  try {
    const allTabs = await browser.tabs.query({ currentWindow: true })
    const tab = allTabs.find((t) => {
      if (!t.url)
        return false
      try {
        const markUrl = new URL(props.mark.url)
        const tabUrl = new URL(t.url)
        return markUrl.origin + markUrl.pathname === tabUrl.origin + tabUrl.pathname
      }
      catch {
        return false
      }
    })

    if (tab?.id) {
      await sendMessage('show-screenshot-preview', { mark: toRaw(props.mark) }, { context: 'content-script', tabId: tab.id })
    }
    else {
      previewImage.value = screenshotUrl.value ?? null
    }
  }
  catch {
    previewImage.value = screenshotUrl.value ?? null
  }
}
</script>

<template>
  <li class="group relative flex items-start gap-2">
    <!-- 文本标记：颜色指示器 -->
    <div
      v-if="mark.type !== 'video'"
      class="color-indicator h-[20px] w-1 flex-shrink-0 rounded-full"
      :style="{ backgroundColor: mark.color }"
    />
    <!-- 视频标记：播放图标 -->
    <div
      v-else
      class="h-[20px] w-5 flex-shrink-0 flex items-center justify-center"
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        class="h-4 w-4"
        :style="{ color: mark.color }"
        viewBox="0 0 20 20"
        fill="currentColor"
      >
        <path
          fill-rule="evenodd"
          d="M10 18a8 8 0 100-16 8 8 0 000 16zM9.555 7.168A1 1 0 008 8v4a1 1 0 001.555.832l3-2a1 1 0 000-1.664l-3-2z"
          clip-rule="evenodd"
        />
      </svg>
    </div>

    <div class="min-w-0 flex-1">
      <!-- 视频标记头部信息 -->
      <div v-if="mark.type === 'video'" class="flex items-center gap-2 mb-1">
        <span
          class="inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-medium text-white"
          :style="{ backgroundColor: mark.color }"
        >
          {{ mark.isLive ? '● LIVE' : mark.text }}
        </span>
        <span
          v-if="mark.platform && mark.platform !== 'generic'"
          class="text-[11px] text-neutral-400 dark:text-neutral-500 capitalize"
        >
          {{ mark.platform }}
        </span>
        <span
          v-if="!mark.isLive && mark.duration"
          class="text-[11px] text-neutral-400 dark:text-neutral-500"
        >
          / {{ formatDuration(mark.duration) }}
        </span>
      </div>

      <div class="cursor-pointer" @click="emit('goto', mark)">
        <!-- 文本标记内容 -->
        <div
          v-if="mark.type !== 'video'"
          class="rich-text-content text-neutral-800 dark:text-neutral-200 ease-in-out max-w-none overflow-hidden text-sm font-medium transition-all duration-300"
          :class="isExpanded ? 'max-h-96' : 'max-h-5'"
          v-html="mark.html || mark.text"
        />
        <!-- 视频标记：缩略图 或 时间文本（容器进入视口才从 IDB 拉取 Blob） -->
        <div
          v-else-if="mark.screenshot || mark.screenshotId"
          ref="screenshotEl"
          class="mt-1 overflow-hidden rounded"
        >
          <img
            v-if="screenshotUrl"
            :src="screenshotUrl"
            class="h-auto max-h-24 max-w-full object-contain cursor-zoom-in"
            alt="视频截图"
            loading="lazy"
            @click.stop="handleScreenshotClick"
          >
          <div v-else class="h-[90px] w-full rounded bg-neutral-200 dark:bg-neutral-700 animate-pulse" />
        </div>
        <div
          v-else
          class="text-sm text-neutral-600 dark:text-neutral-400 hover:text-amber-600 dark:hover:text-amber-400 transition-colors"
        >
          {{ mark.text }} — 点击跳转
        </div>
      </div>
      <div v-if="isEditing" class="mt-2">
        <textarea
          ref="textareaRef"
          v-model="editingNote"
          class="border-neutral-300 dark:bg-neutral-700 dark:border-neutral-600 w-full rounded-md p-2 text-sm focus:border-amber-500 focus:ring-1 focus:ring-amber-500"
          @keydown.enter.prevent="handleSave"
          @keydown.esc="emit('cancel')"
        />
        <div class="mt-2 flex justify-end gap-2">
          <button
            class="action-button bg-neutral-200 text-neutral-800 hover:bg-neutral-300 dark:bg-neutral-600 dark:text-neutral-200 dark:hover:bg-neutral-500 rounded-md px-3 py-1 text-sm font-medium"
            @click.stop="emit('cancel')"
          >
            取消
          </button>
          <button
            class="action-button bg-amber-500 hover:bg-amber-600 rounded-md px-3 py-1 text-sm font-medium text-neutral-900"
            @click.stop="handleSave"
          >
            保存
          </button>
        </div>
      </div>
      <p
        v-else
        :title="mark.note"
        class="text-neutral-500 dark:text-neutral-400 dark:hover:text-amber-400 ease-in-out mt-1 cursor-pointer overflow-hidden text-xs transition-all duration-300 hover:text-amber-600"
        :class="isNoteExpanded ? 'max-h-96' : 'max-h-5'"
        @click.stop="emit('edit', mark)"
      >
        {{ mark.note || '点击添加备注...' }}
      </p>
    </div>
    <div class="relative flex-shrink-0">
      <!-- 图片放大预览 overlay -->
      <div
        v-if="previewImage"
        class="fixed inset-0 bg-black/80 flex items-center justify-center p-4"
        :style="{ zIndex: Z_LAYERS.modal }"
        @click="previewImage = null"
      >
        <img
          :src="previewImage"
          class="max-w-full max-h-full object-contain rounded"
          alt="预览"
        >
      </div>
      <button
        class="text-neutral-400 hover:text-neutral-600 rounded-full p-1 opacity-0 group-hover:opacity-100 transition-opacity duration-200"
        title="更多操作"
        @click.stop="onMenuClick"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          class="h-5 w-5"
          viewBox="0 0 20 20"
          fill="currentColor"
        >
          <path
            d="M10 6a2 2 0 110-4 2 2 0 010 4zM10 12a2 2 0 110-4 2 2 0 010 4zM10 18a2 2 0 110-4 2 2 0 010 4z"
          />
        </svg>
      </button>

      <transition name="fade-scale">
        <div
          v-if="activeMenu === mark.id"
          class="bg-white border-neutral-200 dark:bg-neutral-700 dark:border-neutral-600 absolute right-0 w-48 rounded-md border"
          :class="menuOpensUp ? 'bottom-full mb-2' : 'mt-2'"
          :style="{ zIndex: Z_LAYERS.menuElevated }"
          @click.stop
        >
          <div class="py-1">
            <button
              class="text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-600 flex w-full items-center gap-2 px-4 py-2 text-left text-sm"
              @click="emit('toggleExpand', mark.id)"
            >
              <span>{{ isExpanded ? '收起标记' : '展开标记' }}</span>
            </button>
            <button
              v-if="mark.note"
              class="text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-600 flex w-full items-center gap-2 px-4 py-2 text-left text-sm"
              @click="emit('toggleNoteExpand', mark.id)"
            >
              <span>{{ isNoteExpanded ? '收起备注' : '展开备注' }}</span>
            </button>
            <div class="border-neutral-100 dark:border-neutral-600 my-1 border-t" />
            <button
              class="text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-600 w-full px-4 py-2 text-left text-sm"
              @click="emit('openTagPicker', mark)"
            >
              管理标签
            </button>

            <button
              class="text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-600 flex w-full items-center gap-2 px-4 py-2 text-left text-sm"
              @click="emit('copy', mark)"
            >
              <span>复制标记</span>
            </button>
            <button
              class="hover:bg-red-50 dark:hover:bg-red-900/50 w-full px-4 py-2 text-left text-sm text-red-600 dark:text-red-400"
              @click="emit('remove', mark)"
            >
              删除标记
            </button>
          </div>
        </div>
      </transition>
    </div>
  </li>
</template>
