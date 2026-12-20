<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { analysisTemplateConfig } from '~/logic/storage'
import { normalizeTemplate, validateTemplate } from '~/logic/analysisTemplate'
import { BUILT_IN_CINEMA_TEMPLATE, BUILT_IN_LITE_TEMPLATE } from '~/logic/analysisTemplates'
import { buildTagHierarchy } from '~/logic/tagTree'
import type { TagHierarchyNode } from '~/logic/tagTree'
import { saveAnalysisMark, showFeedbackToast } from '../videoMarker'

/**
 * 拆解维度选择器（Analysis Mode 第四交互视图，Spec: 2026-12-20-analysis-mode-design）
 *
 * 一级：域（数字键 1-9）→ 二级：该域细目（类别拍平展示，数字键选中即静默打标）
 * 打标后保持打开便于同镜头连续多维打标；Esc 二级返回一级、一级关闭
 * 数字键 capture + preventDefault：抢占页面数字键（YouTube 数字键按比例 seek）
 * 超过 9 个细目（电影学院版）数字键只映射前 9，其余点选兜底
 */
const props = defineProps<{
  onMarked?: () => void
}>()

const emit = defineEmits<{
  (e: 'close'): void
}>()

const visible = ref(false)
const level = ref<'domain' | 'items'>('domain')
const activeDomain = ref<TagHierarchyNode | null>(null)
const lastFeedback = ref('')

const domains = computed<TagHierarchyNode[]>(() => {
  const config = analysisTemplateConfig.value
  let template = BUILT_IN_LITE_TEMPLATE
  if (config.activeId === 'cinema')
    template = BUILT_IN_CINEMA_TEMPLATE
  else if (config.activeId === 'custom' && config.custom) {
    const validated = validateTemplate(config.custom)
    if (validated.ok)
      template = validated.template
  }

  const { tags } = normalizeTemplate(template)
  return buildTagHierarchy(tags).filter(node => node.children.length > 0)
})

// 二级列表：域下全部细目（类别拍平），num 为选择器内数字键序号
const activeItems = computed(() => {
  if (!activeDomain.value)
    return []
  const items: { id: string, name: string, category: string, num: number }[] = []
  let num = 0
  for (const category of activeDomain.value.children) {
    for (const item of category.children)
      items.push({ id: item.tag.id, name: item.tag.name, category: category.tag.name, num: ++num })
  }
  return items
})

function selectDomain(index: number) {
  const domain = domains.value[index]
  if (!domain)
    return
  activeDomain.value = domain
  level.value = 'items'
}

async function markItem(itemId: string, itemName: string) {
  const result = await saveAnalysisMark([itemId])
  if (result.success && result.mark) {
    lastFeedback.value = `${itemName} @ ${result.mark.text}`
    showFeedbackToast(`已标记: ${itemName} @ ${result.mark.text}`)
    props.onMarked?.()
  }
  else {
    lastFeedback.value = result.message || '标记失败'
  }
}

function handleKey(e: KeyboardEvent) {
  if (!visible.value)
    return

  if (e.key === 'Escape') {
    if (level.value === 'items') {
      level.value = 'domain'
      activeDomain.value = null
    }
    else {
      emit('close')
    }
    return
  }

  const digit = Number.parseInt(e.key, 10)
  if (Number.isNaN(digit) || digit < 1 || digit > 9)
    return

  e.preventDefault()
  e.stopPropagation()

  if (level.value === 'domain') {
    selectDomain(digit - 1)
  }
  else {
    const item = activeItems.value[digit - 1]
    if (item)
      markItem(item.id, item.name)
  }
}

function show() {
  level.value = 'domain'
  activeDomain.value = null
  lastFeedback.value = ''
  visible.value = true
  window.addEventListener('keydown', handleKey, true)
}

function hide() {
  visible.value = false
  window.removeEventListener('keydown', handleKey, true)
}

onMounted(show)
onUnmounted(hide)

defineExpose({ show, hide })
</script>

<template>
  <div
    v-if="visible"
    class="analysis-selector fixed bottom-[48px] left-1/2 -translate-x-1/2 max-w-[92vw] rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white/95 dark:bg-neutral-800/95 backdrop-blur px-[14px] py-[10px] font-sans shadow-2xl select-none"
  >
    <div class="flex items-center gap-[8px] mb-[8px]">
      <span class="text-[12px] font-medium text-neutral-700 dark:text-neutral-200">🎯 拆解模式</span>
      <span class="text-[11px] text-neutral-400 dark:text-neutral-500">
        {{ level === 'domain' ? '数字键选域 · Esc 关闭' : '数字键打标 · Esc 返回' }}
      </span>
      <span v-if="lastFeedback" class="text-[11px] text-amber-600 dark:text-amber-400 ml-auto">{{ lastFeedback }}</span>
    </div>

    <div v-if="level === 'domain'" class="flex flex-wrap gap-[6px]">
      <button
        v-for="(domain, i) in domains"
        :key="domain.tag.id"
        class="flex items-center gap-[6px] rounded-md border border-neutral-200 dark:border-neutral-600 bg-neutral-50 dark:bg-neutral-700 px-[10px] py-[6px] text-[13px] text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-600 transition-colors"
        :style="{ borderBottom: `2px solid ${domain.tag.color}` }"
        @click="selectDomain(i)"
      >
        <kbd
          class="rounded-[3px] px-[5px] py-[1px] font-mono text-[11px] text-white"
          :style="{ backgroundColor: domain.tag.color }"
        >{{ i + 1 }}</kbd>
        {{ domain.tag.name }}
      </button>
    </div>

    <div v-else-if="activeDomain" class="flex flex-wrap gap-x-[10px] gap-y-[6px] max-h-[220px] overflow-y-auto">
      <template v-for="(item, i) in activeItems" :key="item.id">
        <span
          v-if="i === 0 || activeItems[i - 1].category !== item.category"
          class="w-full text-[10px] tracking-wide text-neutral-400 dark:text-neutral-500"
        >{{ item.category }}</span>
        <button
          :key="item.id"
          class="flex items-center gap-[6px] rounded-md border border-neutral-200 dark:border-neutral-600 bg-neutral-50 dark:bg-neutral-700 px-[10px] py-[6px] text-[13px] text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-600 transition-colors"
          @click="markItem(item.id, item.name)"
        >
          <kbd
            v-if="item.num <= 9"
            class="rounded-[3px] px-[5px] py-[1px] font-mono text-[11px] text-white"
            :style="{ backgroundColor: activeDomain.tag.color }"
          >{{ item.num }}</kbd>
          <span v-else class="w-[16px] text-center font-mono text-[11px] text-neutral-400 dark:text-neutral-500">·</span>
          {{ item.name }}
        </button>
      </template>
    </div>
  </div>
</template>
