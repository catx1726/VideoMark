<script setup lang="ts">
import { computed, ref } from 'vue'
import { CLEANUP_DAYS_THRESHOLD, STORAGE_SOFT_LIMIT_BYTES } from '~/logic/config'
import { Z_LAYERS } from '~/logic/layers'

const props = defineProps<{
  storageUsage: number
  storageQuota: number
  storageUsagePercent: number
  /** 截图容器（IndexedDB videomark-screenshots）字节数 */
  screenshotUsage: number
  /** 截图容器 Blob 条数 */
  screenshotCount: number
}>()

const emit = defineEmits<{
  (e: 'cleanupOld'): void
  (e: 'cleanupUseless'): void
  (e: 'update:expanded', value: boolean): void
}>()

const isExpanded = ref(false)

function toggleExpanded() {
  isExpanded.value = !isExpanded.value
  emit('update:expanded', isExpanded.value)
}

const barColorClass = computed(() => {
  const p = props.storageUsagePercent
  if (p >= 80)
    return 'bg-red-500'
  if (p >= 50)
    return 'bg-yellow-500'
  return 'bg-amber-600'
})

// quota guard：8MB 软阈值告警（预留 storage.local 实际上限 20% 余量），消灭超配额静默失败
const isQuotaWarning = computed(() => props.storageUsage > STORAGE_SOFT_LIMIT_BYTES)
const usageMB = computed(() => (props.storageUsage / 1024 / 1024).toFixed(1))
</script>

<template>
  <div
    class="fixed bottom-0 left-0 right-0 bg-white/80 dark:bg-neutral-800/80 border-t border-neutral-200 dark:border-neutral-700 backdrop-blur-sm transition-all duration-200 ease-in-out"
    :style="{ zIndex: Z_LAYERS.fixedBar }"
    :class="isExpanded ? 'p-4' : 'px-3 py-2'"
  >
    <!-- quota 警告条：仅超过 8MB 软阈值时显示 -->
    <div
      v-if="isQuotaWarning"
      class="mb-2 flex items-center gap-2 rounded-md border border-red-300 dark:border-red-700 bg-red-50 dark:bg-red-900/40 px-3 py-1.5 text-xs text-red-700 dark:text-red-300"
    >
      <svg xmlns="http://www.w3.org/2000/svg" class="h-3.5 w-3.5 flex-shrink-0" viewBox="0 0 20 20" fill="currentColor">
        <path fill-rule="evenodd" d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495zM10 5a.75.75 0 01.75.75v3.5a.75.75 0 01-1.5 0v-3.5A.75.75 0 0110 5zm0 9a1 1 0 100-2 1 1 0 000 2z" clip-rule="evenodd" />
      </svg>
      <span class="flex-1">存储占用 {{ usageMB }}MB 已超过 {{ (STORAGE_SOFT_LIMIT_BYTES / 1024 / 1024).toFixed(0) }}MB 软阈值，接近写入上限，建议使用下方清理功能或导出备份。</span>
    </div>

    <!-- 始终可见的头部行 -->
    <div class="flex items-center gap-3">
      <svg
        xmlns="http://www.w3.org/2000/svg"
        class="h-4 w-4 text-neutral-500 dark:text-neutral-400 flex-shrink-0"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <ellipse cx="12" cy="5" rx="9" ry="3" />
        <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3" />
        <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" />
      </svg>

      <!-- 中间区域始终占满，防止按钮位置跳动 -->
      <div class="flex-1 min-w-0">
        <div v-if="!isExpanded" class="flex items-center gap-2">
          <div class="flex-1 bg-neutral-200 dark:bg-neutral-700 rounded-full overflow-hidden h-1.5">
            <div
              class="h-full rounded-full transition-all duration-300"
              :class="barColorClass"
              :style="{ width: `${storageUsagePercent}%` }"
            />
          </div>
          <span class="text-xs text-neutral-500 dark:text-neutral-400 font-medium flex-shrink-0">
            {{ storageUsagePercent.toFixed(0) }}%
          </span>
        </div>
        <div v-else class="text-sm font-medium text-neutral-700 dark:text-neutral-200 truncate">
          存储空间
        </div>
      </div>

      <button
        class="p-1 text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-200 transition-colors flex-shrink-0"
        :title="isExpanded ? '收起' : '展开存储管理'"
        @click="toggleExpanded"
      >
        <svg
          v-if="!isExpanded"
          xmlns="http://www.w3.org/2000/svg"
          class="h-4 w-4"
          viewBox="0 0 20 20"
          fill="currentColor"
        >
          <path
            fill-rule="evenodd"
            d="M3.293 9.707a1 1 0 010-1.414l6-6a1 1 0 011.414 0l6 6a1 1 0 01-1.414 1.414L11 5.414V17a1 1 0 11-2 0V5.414L4.707 9.707a1 1 0 01-1.414 0z"
            clip-rule="evenodd"
          />
        </svg>
        <svg
          v-else
          xmlns="http://www.w3.org/2000/svg"
          class="h-5 w-5"
          viewBox="0 0 20 20"
          fill="currentColor"
        >
          <path
            fill-rule="evenodd"
            d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z"
            clip-rule="evenodd"
          />
        </svg>
      </button>
    </div>

    <!-- 可折叠内容：CSS Grid 高度坍塌动画 -->
    <div
      class="grid transition-[grid-template-rows] duration-200 ease-in-out"
      :class="isExpanded ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'"
    >
      <div class="overflow-hidden">
        <div class="mt-2 text-neutral-600 dark:text-neutral-400 text-sm">
          <p>
            标记数据（storage.local）: {{ (storageUsage / 1024).toFixed(2) }} KB /
            <span v-if="storageQuota">{{ (storageQuota / 1024 / 1024).toFixed(2) }} MB</span>
            <span v-else>无已知限制</span>
          </p>
          <p class="mt-1">
            截图容器（IndexedDB）:
            {{ (screenshotUsage / 1024 / 1024).toFixed(2) }} MB
            <span class="text-neutral-400 dark:text-neutral-500">· {{ screenshotCount }} 张</span>
          </p>
          <div class="bg-neutral-200 dark:bg-neutral-700 mt-1 h-2 w-full rounded-full overflow-hidden">
            <div
              class="h-full rounded-full transition-all duration-300"
              :class="barColorClass"
              :style="{ width: `${storageUsagePercent}%` }"
            />
          </div>
          <p class="mt-1 text-[12px] text-neutral-400 dark:text-neutral-500">
            进度条仅反映标记数据（storage.local）；截图存于 IndexedDB，不受 10MB local 配额限制。
          </p>
        </div>

        <div class="mt-3 flex gap-2">
          <button
            class="bg-red-100 text-red-800 hover:bg-red-200 dark:bg-red-900/50 dark:text-red-400 dark:hover:bg-red-900 rounded-md px-3 py-1 text-sm font-medium transition-colors"
            @click="emit('cleanupOld')"
          >
            清理 {{ CLEANUP_DAYS_THRESHOLD }} 天前的标记
          </button>
          <button
            class="bg-yellow-100 text-yellow-800 hover:bg-yellow-200 dark:bg-yellow-900/50 dark:text-yellow-400 dark:hover:bg-yellow-900 rounded-md px-3 py-1 text-sm font-medium transition-colors"
            @click="emit('cleanupUseless')"
          >
            清理无备注的标记
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
