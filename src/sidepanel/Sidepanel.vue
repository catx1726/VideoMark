<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, toRaw, watchEffect } from 'vue'
import { sendMessage } from 'webext-bridge/options'
import browser from 'webextension-polyfill'

// Logic
import { useSidepanelData } from './composables/useSidepanelData'
import { useUIState } from './composables/useUIState'
import { useTagActions } from './composables/useTagActions'
import { useMarkActions } from './composables/useMarkActions'
import { useStorageMonitor } from './composables/useStorageMonitor'
import { useJumpBack } from './composables/useJumpBack'

// Components
import SidepanelHeader from './components/SidepanelHeader.vue'
import TagFolder from './components/TagFolder.vue'
import StorageManager from './components/StorageManager.vue'
import { buildFolderTree } from '~/logic/tagTree'
import { Z_LAYERS } from '~/logic/layers'
import { marksByUrl, tagsMetadata } from '~/logic/storage'
import { isDark } from '~/logic/theme'

// --- Setup ---
watchEffect(() => {
  if (isDark.value)
    document.documentElement.classList.add('dark')
  else document.documentElement.classList.remove('dark')
})

// --- Logic Composables ---
const { searchQuery, compactMode, clearSearch, filteredTree, refreshAllMarks } = useSidepanelData()

// --- 层级折叠树（滚动地狱修复，Issue #11 评审）---
// 根层只留 inbox/域/存量标签；类别/细目嵌套进父桶 children（空子树裁剪、totalMarks 汇总）
const folderTree = computed(() => buildFolderTree(filteredTree.value, tagsMetadata.value))
const {
  collapsedStates,
  collapsedUrls,
  expandedTexts,
  expandedNotes,
  activeMarkMenu,
  activeUrlMenu,
  activeFolderMenu,
  activeGroupMenu,
  toggleUrlCollapse,
  closeMenus,
} = useUIState()

const editingMarkId = ref<string | null>(null)

const {
  newTagName,
  isCreatingTag,
  tagPickerVisible,
  editingTagId: _editingTagId,
  editingTagName,
  renameDialogVisible,
  createTag,
  startCreatingTag,
  cancelCreatingTag,
  togglePageTag,
  isPageTagChecked,
  openTagPicker,
  closeTagPicker,
  openRenameDialog,
  confirmRename,
  cancelRename,
  deleteTag,
} = useTagActions()

const {
  gotoMark,
  removeMark,
  saveNote,
  copyMarkText,
  exportToMarkdown,
  exportTagFolder,
  exportGroup,
} = useMarkActions()

const {
  storageUsage,
  storageQuota,
  storageUsagePercent,
  screenshotUsage,
  screenshotCount,
  refreshUsage,
  cleanupOldMarks,
  cleanupUselessMarks,
} = useStorageMonitor()

// 跳转历史回退（视频 currentTime 栈，深度镜像驱动返回按钮可用态）
const { depth: jumpDepth, jumpBack, refreshDepth } = useJumpBack()

async function handleGotoMark(mark: Parameters<typeof gotoMark>[0]) {
  await gotoMark(mark)
  // 跳转目标标签页已激活，查询其栈深度刷新「返回」按钮
  refreshDepth()
}

const isStorageExpanded = ref(false)

// --- 主 header 高度测量（供文件夹行/网页标题吸顶定位，见 layers.ts） ---
const headerCompRef = ref<InstanceType<typeof SidepanelHeader> | null>(null)
let headerResizeObserver: ResizeObserver | null = null

// --- Event Handlers ---

async function removeAllMarksForUrl(url: string) {
  // eslint-disable-next-line no-alert
  if (!confirm(`确定要删除此页面下的所有标记吗？此操作不可撤销。`))
    return

  // 乐观删除：立即在本地标记为删除
  const now = Date.now()
  if (marksByUrl.value[url]) {
    marksByUrl.value[url].forEach((m) => {
      if (!m.deletedAt)
        m.deletedAt = now
    })
  }

  try {
    await sendMessage('remove-marks-by-url', { url }, 'background')
  }
  catch (error) {
    console.error('Failed to remove marks by url:', error)
  }
  closeMenus()
}

async function removeGroupMarks(url: string, group: any) {
  // eslint-disable-next-line no-alert
  if (!confirm(`确定要删除分组「${group.title}」下的所有标记吗？`))
    return

  // 乐观删除：立即在本地标记为删除
  const now = Date.now()
  const marksToRemove = group.marks as Mark[]
  if (marksByUrl.value[url]) {
    marksToRemove.forEach((mToRemove) => {
      const m = marksByUrl.value[url].find(m => m.id === mToRemove.id)
      if (m && !m.deletedAt)
        m.deletedAt = now
    })
  }

  try {
    await sendMessage('remove-marks', { marks: marksToRemove.map(toRaw) }, 'background')
  }
  catch (error) {
    console.error('Failed to remove marks:', error)
  }
  closeMenus()
}

onMounted(() => {
  refreshUsage()
  refreshAllMarks()
  document.addEventListener('click', closeMenus)

  // 测量主 header 实际高度写入 CSS 变量，供下级吸顶定位（母库同款方案）：
  // header 高度可变（新建标签展开时增高），需 ResizeObserver 追踪
  const headerEl = headerCompRef.value?.$el
  if (headerEl instanceof HTMLElement) {
    const updateHeaderHeight = () => {
      document.documentElement.style.setProperty('--sidepanel-header-h', `${headerEl.offsetHeight}px`)
    }
    updateHeaderHeight()
    headerResizeObserver = new ResizeObserver(updateHeaderHeight)
    headerResizeObserver.observe(headerEl)
  }
})

onUnmounted(() => {
  document.removeEventListener('click', closeMenus)
  headerResizeObserver?.disconnect()
})

function toggleGroup(url: string, groupTitle: string, totalMarks: number) {
  if (!collapsedStates.value[url])
    collapsedStates.value[url] = {}
  collapsedStates.value[url][groupTitle] = !isGroupCollapsed(url, groupTitle, totalMarks)
}

function isGroupCollapsed(url: string, groupTitle: string, totalMarks: number): boolean {
  const state = collapsedStates.value[url]?.[groupTitle]
  return state !== undefined ? state : totalMarks > 15
}

function handleOpenOptions() {
  browser.runtime.openOptionsPage()
}

function handleToggleMarkMenu(markId: string) {
  activeMarkMenu.value = activeMarkMenu.value === markId ? null : markId
}

function handleToggleUrlMenu(url: string) {
  activeUrlMenu.value = activeUrlMenu.value === url ? null : url
}

function handleToggleFolderMenu(tagId: string) {
  activeFolderMenu.value = activeFolderMenu.value === tagId ? null : tagId
}

function handleToggleGroupMenu(url: string, title: string) {
  const key = `${url}|${title}`
  activeGroupMenu.value = activeGroupMenu.value === key ? null : key
}

function handleToggleTextExpansion(markId: string) {
  if (expandedTexts.value.has(markId))
    expandedTexts.value.delete(markId)
  else expandedTexts.value.add(markId)
  closeMenus()
}

function handleToggleNoteExpansion(markId: string) {
  if (expandedNotes.value.has(markId))
    expandedNotes.value.delete(markId)
  else expandedNotes.value.add(markId)
  closeMenus()
}

async function handleDeleteTag(tagId: string) {
  if (tagId === 'inbox') {
    // eslint-disable-next-line no-alert
    alert('收集箱 (Inbox) 是默认容器，无法删除。')
    return
  }
  const tagName = tagsMetadata.value[tagId]?.name || tagId
  // eslint-disable-next-line no-alert
  if (!confirm(`确定要删除标签「${tagName}」吗？标记本身不会被删除，而是移回收集箱。`))
    return
  await deleteTag(tagId)
  activeFolderMenu.value = null
}
</script>

<template>
  <main
    class="min-h-screen bg-neutral-100 dark:bg-neutral-900 px-4 font-sans relative text-neutral-800 dark:text-neutral-200 flex flex-col gap-4"
    :class="isStorageExpanded ? 'pb-48' : 'pb-16'"
  >
    <SidepanelHeader
      ref="headerCompRef"
      v-model:new-tag-name="newTagName"
      v-model:search-query="searchQuery"
      v-model:compact-mode="compactMode"
      :is-creating-tag="isCreatingTag"
      :jump-depth="jumpDepth"
      @create-tag="createTag"
      @open-options="handleOpenOptions"
      @start-creating-tag="startCreatingTag"
      @cancel-creating-tag="cancelCreatingTag"
      @clear-search="clearSearch"
      @jump-back="jumpBack"
    />

    <div
      class="flex-1 flex flex-col min-h-0"
      :class="Object.keys(marksByUrl).length === 0 && Object.keys(tagsMetadata).length === 0 ? 'items-center justify-center' : ''"
    >
      <div
        v-if="Object.keys(marksByUrl).length === 0 && Object.keys(tagsMetadata).length === 0"
        class="flex flex-col items-center justify-center text-neutral-500 rounded-md bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 p-6 py-12"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          class="w-[64px] h-[64px] text-neutral-300"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="1.5"
            d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z"
          />
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="1.5"
            d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
          />
        </svg>
        <p class="mt-[16px] font-medium">
          还没有任何视频标记
        </p>
        <p class="text-[14px] text-neutral-400 mt-1 text-center max-w-[240px]">
          在任意网页观看视频时，按下
          <kbd class="px-1 py-0.5 rounded bg-neutral-100 dark:bg-neutral-700 font-mono text-xs border border-neutral-200 dark:border-neutral-600">Ctrl+Shift+L</kbd>
          即可标记当前时间点
        </p>
      </div>
      <div v-else class="space-y-6">
        <TagFolder
          v-for="entry in folderTree"
          :key="entry.tagId"
          :tag-id="entry.tagId"
          :folder="entry.folder"
          :child-folders="entry.children"
          :is-open="entry.tagId === 'inbox'"
          :collapsed-urls="collapsedUrls"
          :collapsed-states="collapsedStates"
          :expanded-texts="expandedTexts"
          :expanded-notes="expandedNotes"
          :editing-mark-id="editingMarkId"
          :active-mark-menu="activeMarkMenu"
          :active-url-menu="activeUrlMenu"
          :active-folder-menu="activeFolderMenu"
          :active-group-menu="activeGroupMenu"
          @toggle-folder-menu="handleToggleFolderMenu"
          @export-tag-folder="exportTagFolder"
          @open-rename-dialog="openRenameDialog"
          @remove-tag-from-all="handleDeleteTag"
          @toggle-url-collapse="toggleUrlCollapse"
          @toggle-url-menu="handleToggleUrlMenu"
          @export-markdown="exportToMarkdown"
          @open-tag-picker="u => openTagPicker(u)"
          @remove-all-marks="removeAllMarksForUrl"
          @toggle-group="toggleGroup"
          @toggle-group-menu="handleToggleGroupMenu"
          @export-group="exportGroup"
          @open-group-tag-picker="(u, _t) => openTagPicker(u)"
          @remove-group-marks="removeGroupMarks"
          @goto-mark="handleGotoMark"
          @edit-mark="m => { editingMarkId = m.id }"
          @save-note="(m, note) => { saveNote(m.id, m.url, note); editingMarkId = null }"
          @cancel-edit="editingMarkId = null"
          @remove-mark="removeMark"
          @copy-mark="copyMarkText"
          @toggle-text-expansion="handleToggleTextExpansion"
          @toggle-note-expansion="handleToggleNoteExpansion"
          @toggle-mark-menu="handleToggleMarkMenu"
          @open-mark-tag-picker="(u, id) => openTagPicker(u, id)"
        />

        <div
          v-if="Object.keys(filteredTree).length === 0 && searchQuery.trim()"
          class="text-center text-neutral-500 py-8"
        >
          <p>未找到包含「{{ searchQuery }}」的标记</p>
          <button
            class="mt-2 text-sm text-amber-600 hover:text-amber-700 dark:text-amber-400 dark:hover:text-amber-300"
            @click="clearSearch"
          >
            清除搜索
          </button>
        </div>
      </div>
    </div>

    <StorageManager
      v-model:expanded="isStorageExpanded"
      :storage-usage="storageUsage"
      :storage-quota="storageQuota"
      :storage-usage-percent="storageUsagePercent"
      :screenshot-usage="screenshotUsage"
      :screenshot-count="screenshotCount"
      @cleanup-old="cleanupOldMarks"
      @cleanup-useless="cleanupUselessMarks"
    />

    <!-- Tag Picker Dialog -->
    <div
      v-if="tagPickerVisible"
      class="fixed inset-0 bg-black/40 flex items-center justify-center"
      :style="{ zIndex: Z_LAYERS.modal }"
      @click.self="closeTagPicker"
    >
      <div class="bg-white dark:bg-neutral-800 rounded-md border border-neutral-200 dark:border-neutral-700 p-5 w-80 max-w-full mx-4">
        <h3 class="text-base font-semibold mb-3 text-neutral-800 dark:text-neutral-200">
          标签
        </h3>
        <div class="space-y-2 max-h-60 overflow-y-auto">
          <label class="flex items-center gap-2 p-2 rounded hover:bg-neutral-100 dark:hover:bg-neutral-700 cursor-pointer">
            <input
              type="checkbox"
              :checked="isPageTagChecked('inbox')"
              class="h-4 w-4"
              @change="togglePageTag('inbox')"
            >
            <span class="text-sm text-neutral-700 dark:text-neutral-200">收集箱 (Inbox)</span>
          </label>
          <label
            v-for="tag in Object.values(tagsMetadata)"
            :key="tag.id"
            class="flex items-center gap-2 p-2 rounded hover:bg-neutral-100 dark:hover:bg-neutral-700 cursor-pointer"
          >
            <input
              type="checkbox"
              :checked="isPageTagChecked(tag.id)"
              class="h-4 w-4"
              @change="togglePageTag(tag.id)"
            >
            <span class="w-3 h-3 rounded-full flex-shrink-0" :style="{ backgroundColor: tag.color }" />
            <span class="text-sm text-neutral-700 dark:text-neutral-200">{{ tag.name }}</span>
          </label>
        </div>
        <div class="flex justify-end mt-4">
          <button
            class="px-4 py-2 text-sm font-medium text-neutral-900 bg-amber-500 rounded-md hover:bg-amber-600"
            @click="closeTagPicker"
          >
            完成
          </button>
        </div>
      </div>
    </div>

    <!-- Rename Tag Dialog -->
    <div
      v-if="renameDialogVisible"
      class="fixed inset-0 bg-black/40 flex items-center justify-center"
      :style="{ zIndex: Z_LAYERS.modal }"
      @click.self="cancelRename"
    >
      <div class="bg-white dark:bg-neutral-800 rounded-md border border-neutral-200 dark:border-neutral-700 p-5 w-72 max-w-full mx-4">
        <h3 class="text-base font-semibold mb-3 text-neutral-800 dark:text-neutral-200">
          重命名标签
        </h3>
        <input
          v-model="editingTagName"
          type="text"
          class="w-full px-3 py-2 border border-neutral-300 dark:border-neutral-600 rounded-md text-sm bg-neutral-50 dark:bg-neutral-700 text-neutral-800 dark:text-neutral-200 focus:border-amber-500 focus:ring-1 focus:ring-amber-500"
          placeholder="输入新标签名称"
          @keydown.enter.prevent="confirmRename"
          @keydown.esc="cancelRename"
        >
        <div class="flex justify-end gap-2 mt-4">
          <button
            class="px-4 py-2 text-sm font-medium text-neutral-700 bg-neutral-200 rounded-md hover:bg-neutral-300 dark:bg-neutral-600 dark:text-neutral-200 dark:hover:bg-neutral-500"
            @click="cancelRename"
          >
            取消
          </button>
          <button
            class="px-4 py-2 text-sm font-medium text-neutral-900 bg-amber-500 rounded-md hover:bg-amber-600"
            @click="confirmRename"
          >
            确认
          </button>
        </div>
      </div>
    </div>
  </main>
</template>

<style>
/* Sidepanel-only: always reserve scrollbar space with invisible track */
html {
  overflow-y: scroll;
  background-color: var(--scrollbar-page-bg);
  scrollbar-width: thin;
  /* Firefox: thumb color + track color (must be opaque, not transparent) */
  scrollbar-color: var(--scrollbar-thumb) var(--scrollbar-page-bg);
}
.dark html {
  background-color: var(--scrollbar-page-bg);
}

.fade-scale-enter-active,
.fade-scale-leave-active {
  transition:
    opacity 0.15s ease,
    transform 0.15s ease;
}
.fade-scale-enter-from,
.fade-scale-leave-to {
  opacity: 0;
  transform: scale(0.95) translateY(-10px);
  transform-origin: top right;
}
.rich-text-content :where(p, ul, ol, pre, blockquote) {
  margin-top: 0;
  margin-bottom: 0;
}
.rich-text-content > *:not(:first-child) {
  margin-top: 0.5rem;
}
.rich-text-content :where(ul, ol) {
  padding-left: 1.25rem;
}
.rich-text-content :where(code):not(pre *) {
  font-size: 0.875em;
  background-color: var(--code-inline-bg);
  color: var(--code-inline-text);
  padding: 0.125rem 0.375rem;
  border-radius: 0.25rem;
  font-weight: 400;
}
.rich-text-content :where(pre) {
  background-color: var(--code-block-bg);
  padding: 0.75rem;
  border-radius: 0.375rem;
  overflow-x: auto;
  font-size: 0.875em;
}
.rich-text-content :where(pre code) {
  background-color: transparent;
  padding: 0;
  border-radius: 0;
  color: inherit;
  font-weight: inherit;
}
.rich-text-content :where(strong, b) {
  font-weight: 600;
}
.rich-text-content :where(em, i) {
  font-style: italic;
}
summary::-webkit-details-marker {
  display: none;
}
summary {
  list-style: none;
}
</style>
