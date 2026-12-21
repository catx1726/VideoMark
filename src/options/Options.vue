<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch, watchEffect } from 'vue'
import { cloneDeep } from 'lodash-es'
import browser from 'webextension-polyfill'
import { sendMessage } from 'webext-bridge/options'
import { unzipSync, zipSync } from 'fflate'
import { getLogs } from '../logic/errorCollector'
import { getActiveSectionId } from './scrollSpy'
import AnalysisTemplatePanel from './components/AnalysisTemplatePanel.vue'
import { settings, settingsReady } from '~/logic/settings'
import { Z_LAYERS } from '~/logic/layers'
import { isDark } from '~/logic/theme'
import { dataReady, marksByUrl, syncConfig, syncReady, syncStatus, tagsMetadata, tagsReady } from '~/logic/storage'
import { createGist, getGists } from '~/logic/sync'
import { getScreenshotBlob, putScreenshot } from '~/logic/screenshotStore'
import { isReshowDisabled } from '~/logic/coachTip'
import {
  BackupParseError,
  applyBackup,
  buildBackup,
  buildZipEntries,
  collectScreenshotIds,
  countBackupStats,
  filterReferencedScreenshots,
  parseBackupZip,
  restoredSettings,
} from '~/logic/backup'
import type { BackupFile } from '~/logic/backup'
import { t } from '~/logic/i18n'
import { VIDEO_MARK_COMMAND } from '~/logic/config'

// Local state for editing to enable explicit saving
const localSettings = reactive(cloneDeep(settings.value))
const saveStatus = ref('')
const syncConnectStatus = ref('')
const isJustSaved = ref(false)
let saveTimeout: number | undefined
let saveResetTimeout: number | undefined

// 主题：共享 isDark（手动切换 + 跟随系统，见 logic/theme.ts）
watchEffect(() => {
  if (isDark.value)
    document.documentElement.classList.add('dark')
  else document.documentElement.classList.remove('dark')
})

// --- 快捷键设置 ---
const videoMarkShortcut = ref('Ctrl+Shift+L')
const analysisShortcut = ref('')
const shortcutError = ref('')
const shortcutSuccess = ref('')

onMounted(async () => {
  try {
    const commands = await browser.commands.getAll()
    const cmd = commands.find(c => c.name === VIDEO_MARK_COMMAND)
    if (cmd?.shortcut)
      videoMarkShortcut.value = cmd.shortcut
    const analysisCmd = commands.find(c => c.name === 'analysis-mode')
    if (analysisCmd?.shortcut)
      analysisShortcut.value = analysisCmd.shortcut
  }
  catch {
    // ignore
  }
})

async function updateVideoMarkShortcut() {
  shortcutError.value = ''
  shortcutSuccess.value = ''
  try {
    await browser.commands.update({
      name: VIDEO_MARK_COMMAND,
      shortcut: videoMarkShortcut.value.trim() || undefined,
    })
    shortcutSuccess.value = '快捷键已更新！'
    setTimeout(() => {
      shortcutSuccess.value = ''
    }, 2000)
  }
  catch (e: any) {
    shortcutError.value = e.message || '格式无效，请检查快捷键组合'
  }
}

// Watch for external changes to settings (e.g., sync) and update local state
watch(
  settings,
  (newSettings) => {
    Object.assign(localSettings, cloneDeep(newSettings))
  },
  { deep: true },
)

const blacklistText = computed({
  get: () => localSettings.blacklist.join('\n'),
  set: (value) => {
    localSettings.blacklist = value
      .split('\n')
      .map(line => line.trim())
      .filter(Boolean)
  },
})

const alertInfo = reactive({
  visible: false,
  title: '提示',
  message: '',
  isHtml: false,
  onConfirm: null as (() => void) | null,
})

function showAlert(message: string, title = '提示', isHtml = false) {
  alertInfo.title = title
  alertInfo.message = message
  alertInfo.isHtml = isHtml
  alertInfo.onConfirm = null
  alertInfo.visible = true
}

/** 确认/取消双按钮模态（导入等不可逆操作前使用） */
function showConfirmDialog(message: string, onConfirm: () => void, title = '确认') {
  alertInfo.title = title
  alertInfo.message = message
  alertInfo.isHtml = false
  alertInfo.onConfirm = onConfirm
  alertInfo.visible = true
}

function confirmAlert() {
  const callback = alertInfo.onConfirm
  hideAlert()
  callback?.()
}

// ========== 备份与恢复 ==========
const fileInputRef = ref<HTMLInputElement | null>(null)
const backupBusy = ref(false)

// --- 首次引导状态行（双用途：isReshowDisabled 同判文案与按钮禁用，见 logic/coachTip.ts）---
const isOnboardingReshowDisabled = computed(() => isReshowDisabled(settings.value.coachTipDone, settings.value.videoShortcutHintDone))

function reshowOnboarding() {
  settings.value.coachTipDone = false
  settings.value.videoShortcutHintDone = false
  showAlert('已重置首次引导。下次标记视频时将重新出现引导提示。', '引导已重置')
}

const backupErrorMessages: Record<string, string> = {
  json: '文件不是有效的备份包（无法解析）。',
  format: '不是 VideoMark 备份文件。',
  version: '备份版本不受支持，请先升级扩展。',
  data: '备份数据不完整，无法导入。',
}

async function exportBackup() {
  if (backupBusy.value)
    return
  backupBusy.value = true
  try {
    await Promise.all([dataReady, tagsReady, settingsReady])
    const backup = buildBackup(marksByUrl.value, tagsMetadata.value, { ...settings.value })
    const shotIds = collectScreenshotIds(marksByUrl.value)
    const screenshots = []
    for (const id of shotIds) {
      const blob = await getScreenshotBlob(id)
      if (!blob)
        continue
      screenshots.push({
        markId: id,
        bytes: new Uint8Array(await blob.arrayBuffer()),
        mime: blob.type || 'application/octet-stream',
      })
    }

    const zipped = zipSync(buildZipEntries(backup, screenshots))
    const blob = new Blob([zipped], { type: 'application/zip' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    const now = new Date()
    const pad = (n: number) => String(n).padStart(2, '0')
    a.download = `videomark-backup-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.zip`
    a.click()
    URL.revokeObjectURL(url)

    const stats = countBackupStats(backup)
    showAlert(`已导出 ${stats.marks} 条标记、${stats.tags} 个标签、${screenshots.length} 张截图。`, '备份完成')
  }
  catch (error) {
    console.error('[Backup] Export failed:', error)
    showAlert(`导出失败：${(error as Error).message}`)
  }
  finally {
    backupBusy.value = false
  }
}

function onImportFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = '' // 允许再次选择同一文件
  if (!file || backupBusy.value)
    return

  backupBusy.value = true
  file.arrayBuffer()
    .then(buf => parseBackupZip(unzipSync(new Uint8Array(buf))))
    .then(({ backup, screenshots }) => {
      const stats = countBackupStats(backup)
      showConfirmDialog(
        `导入 ${new Date(backup.exportedAt).toLocaleString()} 的备份？\n包含 ${stats.marks} 条标记、${stats.tags} 个标签、${screenshots.length} 张截图。合并导入不会删除现有数据。`,
        () => void applyImportedBackup(backup, screenshots),
        '导入备份',
      )
    })
    .catch((err) => {
      const kind = err instanceof BackupParseError ? err.kind : 'json'
      showAlert(backupErrorMessages[kind] ?? backupErrorMessages.json, '导入失败')
    })
    .finally(() => {
      backupBusy.value = false
    })
}

async function applyImportedBackup(
  backup: BackupFile,
  screenshots: Array<{ markId: string, bytes: Uint8Array, mime: string }>,
) {
  try {
    await Promise.all([dataReady, tagsReady, settingsReady])
    const merged = applyBackup(marksByUrl.value, tagsMetadata.value, backup)
    marksByUrl.value = merged.marks
    tagsMetadata.value = merged.tags
    // 整体替换设置：既有 watch(settings, deep) 会自动把 localSettings 同步回来
    settings.value = restoredSettings(backup)

    // 孤儿防护：仅还原合并后 marks 实际引用的截图
    const referenced = filterReferencedScreenshots(screenshots, merged.marks)
    let restoredShots = 0
    for (const shot of referenced) {
      try {
        await putScreenshot(shot.markId, new Blob([shot.bytes], { type: shot.mime }))
        restoredShots++
      }
      catch (error) {
        console.warn('[Backup] Screenshot restore failed:', shot.markId, error)
      }
    }

    const markCount = Object.values(merged.marks).reduce((sum, list) => sum + list.length, 0)
    showAlert(`已导入 ${markCount} 条标记、${Object.keys(merged.tags).length} 个标签、${restoredShots} 张截图。`, '导入完成')
  }
  catch (error) {
    console.error('[Backup] Import failed:', error)
    showAlert(`导入失败：${(error as Error).message}`, '导入失败')
  }
}

function hideAlert() {
  alertInfo.visible = false
  alertInfo.onConfirm = null
}

function showSyncHelp() {
  showAlert(t('sync.helpContent'), t('sync.helpTitle'), true)
}

async function saveSettings() {
  settings.value = cloneDeep(localSettings)
  saveStatus.value = '设置已保存！'
  isJustSaved.value = true
  clearTimeout(saveTimeout)
  clearTimeout(saveResetTimeout)
  saveTimeout = window.setTimeout(() => {
    saveStatus.value = ''
  }, 2000)
  saveResetTimeout = window.setTimeout(() => {
    isJustSaved.value = false
  }, 2000)
  // 通知 background 脚本设置已更新，以便它可以广播刷新指令
  sendMessage('refresh-sidepanel-data', {}, 'background').catch(() => {
    // 忽略错误
  })
}

async function exportLogs() {
  const logs = await getLogs()
  const blob = new Blob([JSON.stringify(logs, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `error-logs-${Date.now()}.json`
  a.click()
}

function withTimeout<T>(promise: Promise<T>, ms: number, reason: string): Promise<T> {
  const timeout = new Promise<never>((_, reject) => {
    setTimeout(() => reject(new Error(reason)), ms)
  })
  return Promise.race([promise, timeout])
}

async function connectSync() {
  if (!syncConfig.value.token) {
    showAlert('请先输入 GitHub Token')
    return
  }

  syncConnectStatus.value = '正在连接 GitHub...'

  try {
    await Promise.all([dataReady, tagsReady, syncReady])

    // Wake up service worker before sending sync message (MV3 reliability)
    try {
      await browser.runtime.getPlatformInfo()
    }
    catch {
      // ignore
    }

    const gists = await getGists(syncConfig.value.token)
    // 查找包含 videomark_sync.json 的 Gist
    const existingGist = gists.find(g => g.files && g.files['videomark_sync.json'])

    if (existingGist) {
      syncConfig.value.gistId = existingGist.id
      // 先强制拉取并合并远程数据，成功后再启用自动同步，防止本地空数据覆盖远程
      // webext-bridge 在 MV3 下有时不返回响应，加超时避免 UI 卡住
      try {
        await triggerPull({ force: true, token: syncConfig.value.token, gistId: existingGist.id })
        syncConfig.value.enabled = true
        showAlert('已成功连接到现有的同步 Gist！')
      }
      catch (err: any) {
        // 拉取失败时重置 gistId，避免用户下次手动启用同步时使用了错误/未验证的 Gist ID
        syncConfig.value.gistId = ''
        throw err
      }
    }
    else {
      // 创建新的
      const newGist = await createGist(syncConfig.value.token, {
        marks: marksByUrl.value,
        tags: tagsMetadata.value,
        lastSync: Date.now(),
      })
      syncConfig.value.gistId = newGist.id
      syncConfig.value.enabled = true
      showAlert('已创建新的同步 Gist 并开启同步！')
      // 新 Gist 创建后拉取一次，以将 lastSyncStatus 置为 success，后续推送才能正常进行
      triggerPull({ force: true, token: syncConfig.value.token, gistId: newGist.id }).catch((err: any) => {
        console.error('[Options] trigger-sync failed:', err)
      })
    }
  }
  catch (err: any) {
    showAlert(`连接失败: ${err.message}`)
  }
  finally {
    syncConnectStatus.value = ''
  }
}

async function triggerPull({ force = false, timeoutMs = 8000, token = '', gistId = '' } = {}) {
  const payload = { force, token, gistId }
  console.warn('[Options] triggerPull started', { force, hasToken: !!token, hasGistId: !!gistId })
  try {
    const result = await withTimeout(
      sendMessage('trigger-sync', payload, 'background'),
      timeoutMs,
      'trigger-sync timeout',
    )
    console.warn('[Options] webext-bridge trigger-sync succeeded:', result)
    return result
  }
  catch (bridgeError: any) {
    console.warn('[Options] webext-bridge trigger-sync failed, falling back to runtime message:', bridgeError)
    const fallbackResult = await withTimeout(
      browser.runtime.sendMessage({ type: 'trigger-sync-pull', ...payload }),
      timeoutMs,
      'trigger-sync-pull timeout',
    )
    console.warn('[Options] runtime fallback trigger-sync-pull result:', fallbackResult)
    return fallbackResult
  }
}

// ========== 左侧导航与 Scroll Spy ==========
const navItems = [
  { id: 'welcome', label: '欢迎使用' },
  { id: 'shortcuts', label: '快捷键设置' },
  { id: 'appearance', label: '外观' },
  { id: 'video-mark', label: '视频标记设置' },
  { id: 'analysis-template', label: '拆解模板' },
  { id: 'blacklist', label: '网站黑名单' },
  { id: 'error-logs', label: '错误日志' },
  { id: 'github-sync', label: 'GitHub 同步' },
  { id: 'backup', label: '备份与恢复' },
  { id: 'about', label: '关于' },
]

const activeSection = ref('welcome')

let isClickScrolling = false
let clickScrollTimeout: number | undefined
let clickTargetId: string | null = null
let rafId: number | null = null

function isElementInViewport(el: HTMLElement) {
  const rect = el.getBoundingClientRect()
  return rect.top < window.innerHeight && rect.bottom > 0
}

function scrollToSection(id: string) {
  activeSection.value = id
  clickTargetId = id
  isClickScrolling = true
  clearTimeout(clickScrollTimeout)
  clickScrollTimeout = window.setTimeout(() => {
    isClickScrolling = false
    const target = clickTargetId ? document.getElementById(clickTargetId) : null
    // 如果目标元素仍在视口中，保持高亮目标；否则按滚动位置校正
    if (target && isElementInViewport(target)) {
      activeSection.value = clickTargetId!
    }
    else {
      updateActiveSection()
    }
    clickTargetId = null
  }, 1000)
  const el = document.getElementById(id)
  if (el) {
    el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
}

function updateActiveSection() {
  const sections = navItems.map(item => ({
    id: item.id,
    offsetTop: document.getElementById(item.id)?.offsetTop ?? 0,
  }))
  activeSection.value = getActiveSectionId(
    window.scrollY,
    window.innerHeight,
    document.documentElement.scrollHeight,
    sections,
  )
}

function onScroll() {
  if (isClickScrolling)
    return
  if (rafId)
    return
  rafId = requestAnimationFrame(() => {
    updateActiveSection()
    rafId = null
  })
}

onMounted(() => {
  window.addEventListener('scroll', onScroll, { passive: true })
  updateActiveSection()
})

onUnmounted(() => {
  window.removeEventListener('scroll', onScroll)
  clearTimeout(clickScrollTimeout)
  if (rafId)
    cancelAnimationFrame(rafId)
})
</script>

<template>
  <main class="w-full max-w-[1100px] mx-auto px-[16px] py-[40px] text-neutral-700 dark:text-neutral-200 min-h-screen">
    <div class="grid grid-cols-1 md:grid-cols-[220px_1fr] gap-[32px]">
      <!-- 左侧导航 -->
      <aside class="hidden md:block">
        <div class="sticky top-[40px] self-start">
          <div class="bg-white dark:bg-neutral-800 rounded-md border border-neutral-200 dark:border-neutral-700 p-[16px]">
            <h1 class="text-[20px] font-bold mb-[16px] text-neutral-900 dark:text-neutral-100">
              设置
            </h1>
            <nav class="space-y-1">
              <button
                v-for="item in navItems"
                :key="item.id"
                class="w-full text-left px-[12px] py-[8px] rounded-md text-[14px] transition-colors relative"
                :class="activeSection === item.id
                  ? 'text-amber-600 dark:text-amber-400 font-medium bg-amber-50 dark:bg-amber-900/20'
                  : 'text-neutral-500 dark:text-neutral-400 hover:bg-neutral-50 dark:hover:bg-neutral-700/50'"
                @click="scrollToSection(item.id)"
              >
                <span
                  v-if="activeSection === item.id"
                  class="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-[16px] bg-amber-500 rounded-r-full"
                />
                {{ item.label }}
              </button>
            </nav>
            <div class="mt-[16px] pt-[16px] border-t border-neutral-100 dark:border-neutral-700">
              <button
                class="w-full px-[16px] py-[8px] text-[14px] font-medium rounded-md transition-colors"
                :class="isJustSaved
                  ? 'bg-green-600 text-white cursor-default'
                  : 'bg-amber-500 text-neutral-900 hover:bg-amber-600'"
                :disabled="isJustSaved"
                @click="saveSettings"
              >
                {{ isJustSaved ? '已保存 ✓' : '保存设置' }}
              </button>
            </div>
          </div>
        </div>
      </aside>

      <!-- 右侧内容 -->
      <div class="space-y-8">
        <!-- Welcome Guide -->
        <div id="welcome" class="setting-card border-l-4 border-amber-500 scroll-mt-8">
          <h2 class="text-[18px] font-semibold mb-[16px] flex items-center gap-2">
            👋 欢迎使用 VideoMark
          </h2>
          <div class="space-y-4 text-[14px]">
            <!-- Quick Start -->
            <div class="p-3 bg-neutral-50 dark:bg-neutral-700/50 rounded-md">
              <h3 class="font-bold text-neutral-900 dark:text-neutral-100 mb-1">
                🚀 快速开始
              </h3>
              <p class="text-neutral-600 dark:text-neutral-300">
                在任意网页观看视频时，按下
                <kbd class="px-1.5 py-0.5 rounded bg-neutral-200 dark:bg-neutral-600 font-mono text-xs border border-neutral-300 dark:border-neutral-500">Ctrl+Shift+L</kbd>
                标记当前时间点（可弹窗加备注），或按下
                <kbd class="px-1.5 py-0.5 rounded bg-neutral-200 dark:bg-neutral-600 font-mono text-xs border border-neutral-300 dark:border-neutral-500">Ctrl+Shift+S</kbd>
                静默快速标记。打开侧边栏可查看所有标记。
              </p>
            </div>

            <!-- Core Features -->
            <div class="grid grid-cols-2 gap-4">
              <div>
                <h3 class="font-bold text-neutral-900 dark:text-neutral-100 mb-1">
                  ✨ 核心功能
                </h3>
                <ul class="list-disc list-inside text-neutral-600 dark:text-neutral-400 space-y-1">
                  <li>
                    <strong>视频标记</strong>
                    ：一键记录精彩时刻
                  </li>
                  <li>
                    <strong>缩略图</strong>
                    ：直播自动截图留存
                  </li>
                </ul>
              </div>
              <div>
                <h3 class="font-bold text-neutral-900 dark:text-neutral-100 mb-1">
&nbsp;
                </h3>
                <ul class="list-disc list-inside text-neutral-600 dark:text-neutral-400 space-y-1">
                  <li>
                    <strong>时间回跳</strong>
                    ：点击标记瞬间定位
                  </li>
                  <li>
                    <strong>备注整理</strong>
                    ：为每个标记添加笔记
                  </li>
                </ul>
              </div>
            </div>

            <!-- 首次引导状态（Coach Tip / 快捷键提示，Spec: 2026-12-20-coach-tip-design） -->
            <div class="pt-2 border-t border-neutral-100 dark:border-neutral-700 flex items-center justify-between gap-2">
              <p class="text-[13px] text-neutral-500 dark:text-neutral-400">
                {{ isOnboardingReshowDisabled ? '首次引导尚未展示过（标记第一个视频后自动出现）' : '首次引导已展示过。再次显示将在你下次标记视频时出现。' }}
              </p>
              <button
                class="flex-shrink-0 px-[12px] py-1.5 text-[13px] font-medium text-neutral-900 bg-amber-500 rounded-md hover:bg-amber-600 disabled:opacity-50 disabled:cursor-not-allowed"
                :disabled="isOnboardingReshowDisabled"
                @click="reshowOnboarding"
              >
                重新显示引导
              </button>
            </div>

            <!-- Acknowledgments -->
            <div class="pt-2 border-t border-neutral-100 dark:border-neutral-700">
              <h3 class="font-bold text-neutral-900 dark:text-neutral-100 mb-1">
                ❤️ 致谢与支持
              </h3>
              <p class="text-neutral-600 dark:text-neutral-400 mb-2">
                感谢您的使用！如果您觉得这个工具对您有帮助，欢迎分享给朋友。
              </p>
              <div class="flex gap-4">
                <a
                  href="https://github.com/catx1726/VideoMark"
                  target="_blank"
                  class="text-amber-600 hover:text-amber-800 dark:text-amber-400 dark:hover:text-amber-300 underline"
                >
                  GitHub
                </a>
              </div>
            </div>
          </div>
        </div>

        <!-- Shortcut Settings -->
        <div id="shortcuts" class="setting-card scroll-mt-8">
          <h2 class="text-[18px] font-semibold mb-[12px]">
            快捷键
          </h2>
          <p class="text-[14px] text-neutral-500 mb-[16px]">
            视频标记的快捷键可直接在此修改。格式示例：<code class="font-mono text-xs bg-neutral-100 dark:bg-neutral-700 px-1 rounded">Ctrl+Shift+Y</code>、<code class="font-mono text-xs bg-neutral-100 dark:bg-neutral-700 px-1 rounded">Alt+L</code>。
          </p>
          <div class="space-y-4">
            <div class="flex items-center gap-[16px]">
              <label class="w-[96px] shrink-0">视频标记:</label>
              <div class="flex-1 flex items-center gap-2">
                <input
                  v-model="videoMarkShortcut"
                  type="text"
                  class="px-2 py-1 rounded bg-neutral-100 dark:bg-neutral-700 font-mono text-sm border border-neutral-300 dark:border-neutral-500 w-40 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 outline-none"
                  placeholder="Ctrl+Shift+L"
                  @keydown.enter.prevent="updateVideoMarkShortcut"
                >
                <button
                  class="px-3 py-1 text-sm font-medium text-neutral-900 bg-amber-500 rounded hover:bg-amber-600"
                  @click="updateVideoMarkShortcut"
                >
                  更新
                </button>
              </div>
            </div>
            <p v-if="shortcutError" class="text-sm text-red-500">
              {{ shortcutError }}
            </p>
            <p v-if="shortcutSuccess" class="text-sm text-green-600">
              {{ shortcutSuccess }}
            </p>
            <div class="p-3 bg-amber-50 dark:bg-amber-900/20 rounded-md text-[13px] text-amber-800 dark:text-amber-400">
              <strong>⚠️ 提示：</strong>部分组合键（如 Firefox 中的 <code class="font-mono">Ctrl+Shift+L</code>）可能与浏览器内置快捷键冲突。如遇冲突，请尝试其他组合（如 <code class="font-mono">Ctrl+Shift+Y</code>），或前往浏览器扩展管理页面自定义。
            </div>
            <div class="flex items-center gap-[16px]">
              <label class="w-[96px] shrink-0">打开侧边栏:</label>
              <div class="flex-1 flex items-center gap-2">
                <span class="text-[13px] text-neutral-500">点击浏览器工具栏上的扩展图标即可打开侧边栏</span>
              </div>
            </div>
            <div class="flex items-center gap-[16px]">
              <label class="w-[96px] shrink-0">拆解模式:</label>
              <div class="flex-1 flex items-center gap-2">
                <kbd v-if="analysisShortcut" class="font-mono text-[12px] bg-neutral-100 dark:bg-neutral-700 border border-neutral-300 dark:border-neutral-600 rounded px-2 py-0.5">{{ analysisShortcut }}</kbd>
                <span v-else class="text-[13px] text-neutral-500">Alt+Shift+A（可在浏览器扩展快捷键管理页自定义）</span>
                <span class="text-[13px] text-neutral-500">呼出/关闭拆解维度选择器（Analysis Mode）</span>
              </div>
            </div>
          </div>
        </div>

        <!-- Appearance -->
        <div id="appearance" class="setting-card scroll-mt-8">
          <h2 class="text-[18px] font-semibold mb-[12px]">
            外观
          </h2>
          <p class="text-[14px] text-neutral-500 mb-[16px]">
            选择扩展界面（弹出框、侧边栏、设置页及页面内弹窗）的主题。
          </p>
          <div class="flex items-center gap-[16px]">
            <label class="w-[96px] shrink-0">主题:</label>
            <select
              v-model="localSettings.theme"
              class="px-[8px] py-[4px] border rounded-md bg-neutral-50 dark:bg-neutral-800 text-sm"
            >
              <option value="auto">
                跟随系统
              </option>
              <option value="light">
                浅色
              </option>
              <option value="dark">
                深色
              </option>
            </select>
          </div>
        </div>

        <!-- Video Mark Settings -->
        <div id="video-mark" class="setting-card scroll-mt-8">
          <h2 class="text-[18px] font-semibold mb-[12px] flex items-center gap-2">
            <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5 text-amber-500" viewBox="0 0 20 20" fill="currentColor">
              <path fill-rule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM9.555 7.168A1 1 0 008 8v4a1 1 0 001.555.832l3-2a1 1 0 000-1.664l-3-2z" clip-rule="evenodd" />
            </svg>
            视频标记设置
          </h2>
          <p class="text-[14px] text-neutral-500 mb-[16px]">
            配置视频时间点标记的外观和截图行为。
          </p>

          <div class="space-y-5">
            <!-- 默认颜色 -->
            <div class="flex items-center gap-[16px]">
              <label class="w-[96px] shrink-0">默认颜色:</label>
              <div class="flex items-center gap-[12px]">
                <input
                  v-model="localSettings.videoMarkColor"
                  type="color"
                  class="h-8 w-12 p-[4px] border rounded"
                >
                <input
                  v-model="localSettings.videoMarkColor"
                  type="text"
                  class="px-[8px] py-[4px] border rounded-md bg-neutral-50 dark:bg-neutral-800 w-28"
                >
              </div>
            </div>

            <!-- 弹框策略 -->
            <div>
              <label class="block mb-2 text-[14px] font-medium text-neutral-700 dark:text-neutral-300">弹框策略</label>
              <p class="text-[13px] text-neutral-500 mb-3">
                标记视频后是否弹出备注输入框。
              </p>
              <div class="space-y-2">
                <label class="flex items-start gap-2 cursor-pointer">
                  <input
                    v-model="localSettings.notePopupStrategy"
                    type="radio"
                    value="always"
                    class="mt-0.5 h-4 w-4"
                  >
                  <div>
                    <span class="text-[14px] text-neutral-700 dark:text-neutral-200">总是弹窗</span>
                    <p class="text-[12px] text-neutral-500">无论是否全屏，标记后都弹出备注框。</p>
                  </div>
                </label>
                <label class="flex items-start gap-2 cursor-pointer">
                  <input
                    v-model="localSettings.notePopupStrategy"
                    type="radio"
                    value="skip-fullscreen"
                    class="mt-0.5 h-4 w-4"
                  >
                  <div>
                    <span class="text-[14px] text-neutral-700 dark:text-neutral-200">仅全屏状态不弹窗</span>
                    <p class="text-[12px] text-neutral-500">全屏观看时不弹框，避免遮挡视频内容。</p>
                  </div>
                </label>
                <label class="flex items-start gap-2 cursor-pointer">
                  <input
                    v-model="localSettings.notePopupStrategy"
                    type="radio"
                    value="never"
                    class="mt-0.5 h-4 w-4"
                  >
                  <div>
                    <span class="text-[14px] text-neutral-700 dark:text-neutral-200">从不弹窗</span>
                    <p class="text-[12px] text-neutral-500">标记后仅显示 Toast 提示，不弹框。</p>
                  </div>
                </label>
              </div>
            </div>

            <!-- 截图策略 -->
            <div>
              <label class="block mb-2 text-[14px] font-medium text-neutral-700 dark:text-neutral-300">截图策略</label>
              <p class="text-[13px] text-neutral-500 mb-3">
                标记视频时是否自动截取当前画面。
              </p>
              <div class="space-y-2">
                <label class="flex items-start gap-2 cursor-pointer">
                  <input
                    v-model="localSettings.screenshotStrategy"
                    type="radio"
                    value="live-only"
                    class="mt-0.5 h-4 w-4"
                  >
                  <div>
                    <span class="text-[14px] text-neutral-700 dark:text-neutral-200">仅直播时截图（推荐）</span>
                    <p class="text-[12px] text-neutral-500">普通视频不截图以节省空间；直播强制截图，因为事后无法跳转回看。</p>
                  </div>
                </label>
                <label class="flex items-start gap-2 cursor-pointer">
                  <input
                    v-model="localSettings.screenshotStrategy"
                    type="radio"
                    value="always"
                    class="mt-0.5 h-4 w-4"
                  >
                  <div>
                    <span class="text-[14px] text-neutral-700 dark:text-neutral-200">始终截图</span>
                    <p class="text-[12px] text-neutral-500">每次标记都截取缩略图（约 15~30KB/张），方便快速回顾。</p>
                  </div>
                </label>
                <label class="flex items-start gap-2 cursor-pointer">
                  <input
                    v-model="localSettings.screenshotStrategy"
                    type="radio"
                    value="never"
                    class="mt-0.5 h-4 w-4"
                  >
                  <div>
                    <span class="text-[14px] text-neutral-700 dark:text-neutral-200">从不截图</span>
                    <p class="text-[12px] text-neutral-500">仅保存时间戳，最省空间。点击标记即可跳转回视频对应位置。</p>
                  </div>
                </label>
              </div>
            </div>

            <!-- 截图质量与尺寸 -->
            <div class="grid grid-cols-3 gap-4">
              <div>
                <label class="block mb-1 text-[13px] font-medium text-neutral-700 dark:text-neutral-300">宽度 (px)</label>
                <input
                  v-model.number="localSettings.screenshotWidth"
                  type="number"
                  min="160"
                  max="1920"
                  step="10"
                  class="w-full px-[8px] py-[6px] border rounded-md bg-neutral-50 dark:bg-neutral-800 text-sm"
                >
              </div>
              <div>
                <label class="block mb-1 text-[13px] font-medium text-neutral-700 dark:text-neutral-300">高度 (px)</label>
                <input
                  v-model.number="localSettings.screenshotHeight"
                  type="number"
                  min="90"
                  max="1080"
                  step="10"
                  class="w-full px-[8px] py-[6px] border rounded-md bg-neutral-50 dark:bg-neutral-800 text-sm"
                >
              </div>
              <div>
                <label class="block mb-1 text-[13px] font-medium text-neutral-700 dark:text-neutral-300">JPEG 质量</label>
                <input
                  v-model.number="localSettings.screenshotQuality"
                  type="range"
                  min="0.1"
                  max="1"
                  step="0.1"
                  class="w-full h-9 accent-amber-500"
                >
                <div class="text-center text-[12px] text-neutral-500 mt-0.5">
                  {{ Math.round(localSettings.screenshotQuality * 100) }}%
                </div>
              </div>
            </div>

            <!-- 提示说明 -->
            <div class="p-3 bg-amber-50 dark:bg-amber-900/20 rounded-md text-[13px] text-amber-800 dark:text-amber-400">
              <strong>💡 提示：</strong>部分视频网站（如 Netflix、Disney+）受 DRM/CORS 保护，截图功能可能不可用。
            </div>
          </div>
        </div>

        <!-- Analysis Template（拆解模板，Analysis Mode，Spec: 2026-12-20-analysis-mode-design） -->
        <div id="analysis-template" class="setting-card scroll-mt-8">
          <h2 class="text-[18px] font-semibold mb-[12px] flex items-center gap-2">
            <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5 text-amber-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <polygon points="12 2 2 7 12 12 22 7 12 2" />
              <polyline points="2 17 12 22 22 17" />
              <polyline points="2 12 12 17 22 12" />
            </svg>
            拆解模板
          </h2>
          <p class="text-[14px] text-neutral-500 mb-[16px]">
            拆解模式（播放中 Alt+Shift+A 呼出）的分析维度模板，源自《电影艺术》分析框架。
          </p>
          <AnalysisTemplatePanel />
        </div>

        <!-- Blacklist -->
        <div id="blacklist" class="setting-card scroll-mt-8">
          <h2 class="text-[18px] font-semibold mb-[12px]">
            网站黑名单
          </h2>
          <p class="text-[14px] text-neutral-500 mb-[16px]">
            在以下网站禁用此插件，每行输入一个域名（例如 example.com）。
          </p>
          <textarea
            v-model="blacklistText"
            rows="5"
            class="w-full p-[8px] border rounded-md bg-neutral-50 dark:bg-neutral-800 focus:ring-2 focus:ring-amber-500"
            placeholder="google.com&#10;github.com"
          />
        </div>

        <!-- Error Logs -->
        <div id="error-logs" class="setting-card scroll-mt-8">
          <h2 class="text-[18px] font-semibold mb-[12px]">
            错误日志
          </h2>
          <p class="text-[14px] text-neutral-500 mb-[16px]">
            如果扩展运行异常，请导出错误日志发送给我们。
          </p>
          <button
            class="px-[16px] py-2 text-[14px] font-medium text-neutral-900 bg-amber-500 rounded-md hover:bg-amber-600"
            @click="exportLogs"
          >
            导出错误日志
          </button>
        </div>

        <!-- GitHub Sync -->
        <div id="github-sync" class="setting-card scroll-mt-8">
          <div class="flex justify-between items-center mb-[12px]">
            <h2 class="text-[18px] font-semibold">
              GitHub 同步
            </h2>
            <button
              class="text-amber-500 hover:text-amber-700 flex items-center gap-1 text-[13px]"
              @click="showSyncHelp"
            >
              <div class="i-carbon-help text-[16px]" />
              使用指南
            </button>
          </div>
          <p class="text-[14px] text-neutral-500 mb-[16px]">
            使用 GitHub Gist 实现多端标记同步。数据以私有 Gist 形式存储。
          </p>
          <div class="space-y-4">
            <div class="flex flex-col gap-2">
              <label class="text-[14px] font-medium">GitHub Personal Access Token (classic)</label>
              <input
                v-model="syncConfig.token"
                type="password"
                class="w-full px-[8px] py-[4px] border rounded-md bg-neutral-50 dark:bg-neutral-800 focus:ring-2 focus:ring-amber-500"
                placeholder="ghp_xxxxxxxxxxxxxxxxxxxxxxxx"
              >
              <p class="text-[12px] text-neutral-400">
                请确保 Token 已勾选 <strong>'gist'</strong> 权限（无需 repo 权限）。
                <a
                  href="https://github.com/settings/tokens/new?scopes=gist&description=VideoMark-Sync"
                  target="_blank"
                  class="text-amber-500 hover:underline"
                >
                  点此快速生成 Token
                </a>
              </p>
              <p class="text-[11px] text-amber-600/80 mt-1">
                ⚠️ 注意：Token 将以加密/私有形式存储在浏览器本地，建议使用最小权限。
              </p>
            </div>

            <div class="flex items-center gap-4">
              <button
                class="px-[16px] py-2 text-[14px] font-medium text-neutral-900 bg-amber-500 rounded-md hover:bg-amber-600 disabled:opacity-50"
                :disabled="!syncConfig.token"
                @click="connectSync"
              >
                {{ syncConfig.gistId ? '重新连接' : '连接并开启同步' }}
              </button>
              <div v-if="syncConfig.gistId" class="flex flex-col">
                <span class="text-[12px] font-medium" :class="syncStatus.lastSyncStatus === 'error' ? 'text-red-500' : 'text-green-600'">
                  ● {{ syncStatus.lastSyncStatus === 'error' ? '同步失败' : '已连接到云端同步' }}
                </span>
                <span class="text-[11px] text-neutral-400">上次同步: {{ syncStatus.lastSyncTime ? new Date(syncStatus.lastSyncTime).toLocaleString() : '从未' }}</span>
                <p v-if="syncStatus.errorMessage" class="text-[11px] text-red-400 mt-1">
                  {{ syncStatus.errorMessage }}
                </p>
              </div>
            </div>

            <div v-if="syncConfig.gistId" class="pt-2 border-t border-neutral-100 dark:border-neutral-700">
              <label class="flex items-center gap-2 cursor-pointer">
                <input v-model="syncConfig.enabled" type="checkbox" class="h-4 w-4">
                <span class="text-[14px]">启用自动同步</span>
              </label>
            </div>
          </div>
        </div>

        <!-- Backup -->
        <div id="backup" class="setting-card scroll-mt-8">
          <h2 class="text-[18px] font-semibold mb-[12px]">
            备份与恢复
          </h2>
          <p class="text-[14px] text-neutral-500 mb-[12px]">
            导出全量数据（标记、标签、设置、截图）为 zip 文件；导入时合并数据，不会丢失现有标记。
          </p>
          <div class="flex gap-2">
            <button
              class="px-[16px] py-2 text-[14px] font-medium text-neutral-900 bg-amber-500 rounded-md hover:bg-amber-600 disabled:opacity-50 disabled:cursor-not-allowed"
              :disabled="backupBusy"
              @click="exportBackup"
            >
              {{ backupBusy ? '处理中…' : '导出备份' }}
            </button>
            <button
              class="px-[16px] py-2 text-[14px] font-medium text-neutral-700 dark:text-neutral-200 bg-neutral-100 dark:bg-neutral-700 rounded-md hover:bg-neutral-200 dark:hover:bg-neutral-600 disabled:opacity-50 disabled:cursor-not-allowed"
              :disabled="backupBusy"
              @click="fileInputRef?.click()"
            >
              导入备份
            </button>
            <input
              ref="fileInputRef"
              type="file"
              accept=".zip,application/zip"
              class="hidden"
              @change="onImportFile"
            >
          </div>
        </div>

        <!-- About -->
        <div id="about" class="setting-card scroll-mt-8">
          <h2 class="text-[18px] font-semibold mb-[12px]">
            关于
          </h2>
          <p class="text-[14px] text-neutral-500">
            VideoMark v0.1.0 — 在网页视频中标记精彩时刻。
          </p>
          <p class="text-[13px] text-neutral-400 mt-2">
            数据全部存储在浏览器本地，无需登录，保护隐私。
          </p>
        </div>
      </div>
    </div>

    <!-- 弹窗提示 -->
    <div
      v-if="alertInfo.visible"
      class="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4"
      :style="{ zIndex: Z_LAYERS.modal }"
      @click.self="hideAlert"
    >
      <div
        class="bg-white dark:bg-neutral-900 rounded-md p-[24px] w-full max-w-md text-neutral-800 dark:text-neutral-200"
      >
        <h3 class="text-[18px] font-semibold mb-[16px]">
          {{ alertInfo.title }}
        </h3>
        <div v-if="alertInfo.isHtml" class="text-[14px] mb-[24px]" v-html="alertInfo.message" />
        <p v-else class="text-[14px] mb-[24px]">
          {{ alertInfo.message }}
        </p>
        <div class="flex justify-end gap-2">
          <button
            v-if="alertInfo.onConfirm"
            class="px-[16px] py-2 text-[14px] font-medium text-neutral-600 dark:text-neutral-300 bg-neutral-100 dark:bg-neutral-700 rounded-md hover:bg-neutral-200 dark:hover:bg-neutral-600"
            @click="hideAlert"
          >
            取消
          </button>
          <button
            class="px-[16px] py-2 text-[14px] font-medium text-neutral-900 bg-amber-500 rounded-md hover:bg-amber-600"
            @click="alertInfo.onConfirm ? confirmAlert() : hideAlert()"
          >
            {{ alertInfo.onConfirm ? '确定' : '确认' }}
          </button>
        </div>
      </div>
    </div>
  </main>
</template>

<style scoped>
.setting-card {
  @apply bg-white dark:bg-neutral-800 p-[24px] rounded-md border border-neutral-200 dark:border-neutral-700;
}

/* 确保平滑滚动生效 */
html {
  scroll-behavior: smooth;
}
</style>
