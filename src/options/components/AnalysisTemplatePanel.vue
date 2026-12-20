<script setup lang="ts">
import { computed, ref } from 'vue'
import { analysisTemplateConfig, tagsMetadata } from '~/logic/storage'
import { settings } from '~/logic/settings'
import { normalizeTemplate, validateTemplate } from '~/logic/analysisTemplate'
import { BUILT_IN_CINEMA_TEMPLATE, BUILT_IN_LITE_TEMPLATE } from '~/logic/analysisTemplates'
import { buildTagHierarchy } from '~/logic/tagTree'
import type { TagHierarchyNode } from '~/logic/tagTree'
import type { AnalysisTemplate } from '~/logic/analysisTemplate'

/**
 * 拆解模板管理（Analysis Mode，Spec: 2026-12-20-analysis-mode-design）
 * 模板切换（lite/cinema/自定义）+ 树形预览 + JSON 导入导出 + 聚合阈值
 * 切换时归一化层级 Tag 并合并写入 tagsMetadata（标签体系/同步/导出全链路复用）
 */
const config = analysisTemplateConfig

// useWebExtensionStorage 写入即持久化（设置即改即存）
const gapSeconds = computed({
  get: () => settings.value.shotCardGapSeconds,
  set: (value: number) => {
    settings.value.shotCardGapSeconds = Number.isFinite(value) && value >= 1 ? Math.min(Math.round(value), 600) : 5
  },
})

const importError = ref('')
const importSuccess = ref('')

const activeTemplate = computed<AnalysisTemplate>(() => {
  if (config.value.activeId === 'cinema')
    return BUILT_IN_CINEMA_TEMPLATE
  if (config.value.activeId === 'custom' && config.value.custom) {
    const validated = validateTemplate(config.value.custom)
    if (validated.ok)
      return validated.template
  }
  return BUILT_IN_LITE_TEMPLATE
})

const templateTree = computed<TagHierarchyNode[]>(() => {
  const { tags } = normalizeTemplate(activeTemplate.value)
  return buildTagHierarchy(tags)
})

function activate(activeId: 'lite' | 'cinema' | 'custom', custom?: AnalysisTemplate) {
  config.value = custom
    ? { activeId, custom: custom as unknown as Record<string, unknown> }
    : { activeId }
  // 层级 Tag 合并写入（幂等：确定性 id 重复写入同值）
  const { tags } = normalizeTemplate(activeTemplate.value)
  tagsMetadata.value = { ...tagsMetadata.value, ...tags }
  importSuccess.value = '模板已切换'
  setTimeout(() => (importSuccess.value = ''), 2000)
}

function onImportFile(e: Event) {
  importError.value = ''
  importSuccess.value = ''
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file)
    return

  const reader = new FileReader()
  reader.onload = () => {
    try {
      const json = JSON.parse(String(reader.result))
      const result = validateTemplate(json)
      if (!result.ok) {
        importError.value = `模板校验失败：${result.error}`
        return
      }
      const normalized = normalizeTemplate(result.template)
      config.value = { activeId: 'custom', custom: normalized.template as unknown as Record<string, unknown> }
      tagsMetadata.value = { ...tagsMetadata.value, ...normalized.tags }
      importSuccess.value = `模板「${normalized.template.name}」导入成功`
    }
    catch {
      importError.value = '文件不是合法 JSON'
    }
  }
  reader.readAsText(file)
}

function exportTemplate() {
  const json = JSON.stringify(activeTemplate.value, null, 2)
  const blob = new Blob([json], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `videomark-analysis-template-${activeTemplate.value.id || 'custom'}.json`
  a.click()
  URL.revokeObjectURL(url)
}
</script>

<template>
  <div class="space-y-5">
    <!-- 模板切换 -->
    <div>
      <label class="block mb-2 text-[14px] font-medium text-neutral-700 dark:text-neutral-300">激活模板</label>
      <p class="text-[13px] text-neutral-500 mb-3">
        拆解模式的维度来源。精简版适配快速打标；电影学院版源自《电影艺术》第三部分章节结构。
      </p>
      <div class="space-y-2">
        <label class="flex items-start gap-2 cursor-pointer">
          <input
            type="radio"
            value="lite"
            :checked="config.activeId === 'lite'"
            class="mt-0.5 h-4 w-4"
            @change="activate('lite')"
          >
          <div>
            <span class="text-[14px] text-neutral-700 dark:text-neutral-200">精简版（4 域）</span>
            <p class="text-[12px] text-neutral-500">剪辑节奏 / 镜头景别 / 声音转折 / 叙事节点，数字键两级可达。</p>
          </div>
        </label>
        <label class="flex items-start gap-2 cursor-pointer">
          <input
            type="radio"
            value="cinema"
            :checked="config.activeId === 'cinema'"
            class="mt-0.5 h-4 w-4"
            @change="activate('cinema')"
          >
          <div>
            <span class="text-[14px] text-neutral-700 dark:text-neutral-200">电影学院版（《电影艺术》全树）</span>
            <p class="text-[12px] text-neutral-500">场面调度 / 摄影 / 剪辑 / 声音 / 叙事 5 域完整展开。</p>
          </div>
        </label>
        <label class="flex items-start gap-2 cursor-pointer" :class="{ 'opacity-50 pointer-events-none': !config.custom }">
          <input
            type="radio"
            value="custom"
            :checked="config.activeId === 'custom'"
            class="mt-0.5 h-4 w-4"
            @change="config.custom && activate('custom')"
          >
          <div>
            <span class="text-[14px] text-neutral-700 dark:text-neutral-200">自定义模板</span>
            <p class="text-[12px] text-neutral-500">{{ config.custom ? '使用导入的自定义模板。' : '尚未导入自定义模板。' }}</p>
          </div>
        </label>
      </div>
    </div>

    <!-- 树形预览 -->
    <div>
      <label class="block mb-2 text-[14px] font-medium text-neutral-700 dark:text-neutral-300">
        当前模板：{{ activeTemplate.name }}
      </label>
      <div class="rounded-md border border-neutral-200 dark:border-neutral-700 p-[12px] max-h-[280px] overflow-y-auto space-y-2">
        <div v-for="domain in templateTree" :key="domain.tag.id">
          <div class="flex items-center gap-2">
            <span class="h-2 w-2 rounded-full shrink-0" :style="{ backgroundColor: domain.tag.color }" />
            <span class="text-[13px] font-semibold text-neutral-700 dark:text-neutral-200">{{ domain.tag.name }}</span>
          </div>
          <div class="ml-4 mt-1 space-y-1">
            <div v-for="category in domain.children" :key="category.tag.id">
              <span class="text-[12px] font-medium text-neutral-500 dark:text-neutral-400">{{ category.tag.name }}</span>
              <div class="flex flex-wrap gap-1 ml-3 mt-0.5">
                <span
                  v-for="item in category.children"
                  :key="item.tag.id"
                  class="rounded-full px-2 py-0.5 text-[11px]"
                  :style="{ backgroundColor: `${domain.tag.color}22`, color: domain.tag.color }"
                >{{ item.tag.name }}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 导入导出 -->
    <div class="flex items-center gap-3 flex-wrap">
      <label class="cursor-pointer rounded-md border border-neutral-300 dark:border-neutral-600 px-[12px] py-[6px] text-[13px] hover:bg-neutral-50 dark:hover:bg-neutral-700">
        导入 JSON
        <input type="file" accept=".json,application/json" class="hidden" @change="onImportFile">
      </label>
      <button
        class="rounded-md border border-neutral-300 dark:border-neutral-600 px-[12px] py-[6px] text-[13px] hover:bg-neutral-50 dark:hover:bg-neutral-700"
        @click="exportTemplate"
      >
        导出当前模板
      </button>
      <span v-if="importSuccess" class="text-[13px] text-green-600 dark:text-green-400">{{ importSuccess }}</span>
      <span v-if="importError" class="text-[13px] text-red-600 dark:text-red-400">{{ importError }}</span>
    </div>

    <!-- 聚合阈值 -->
    <div class="flex items-center gap-[16px]">
      <label class="w-[96px] shrink-0 text-[14px]">镜头卡阈值:</label>
      <div class="flex items-center gap-2">
        <input
          v-model.number="gapSeconds"
          type="number"
          min="1"
          max="60"
          class="px-[8px] py-[4px] border rounded-md bg-neutral-50 dark:bg-neutral-800 w-20"
        >
        <span class="text-[13px] text-neutral-500">秒（相邻打点差 &lt; N 秒且共享同域时自动合并为镜头卡）</span>
      </div>
    </div>
  </div>
</template>
