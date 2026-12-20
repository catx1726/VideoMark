/**
 * Coach Tip（首次引导）纯逻辑
 * Spec: docs/superpowers/specs/2026-12-20-coach-tip-design.md（视频语义适配）
 *
 * 触发条件：首次成功创建视频标记（弹窗路径），且从未被引导过。
 * 「已引导」= 显示过一次 Coach Tip（显示即置位）
 *          或已使用静默快捷键标记（学会即标记，不需要引导）。
 */

export interface CoachTipCondition {
  markSucceeded: boolean
  isSilentMark: boolean
  coachTipDone: boolean
}

export function shouldShowCoachTip(condition: CoachTipCondition): boolean {
  const { markSucceeded, isSilentMark, coachTipDone } = condition
  return markSucceeded && !isSilentMark && !coachTipDone
}

/**
 * Options「重新显示」按钮禁用判定：两个一次性引导（Coach Tip / 快捷键提示）都从未展示时无物可重显。
 * 双用途说明：Options 状态文案同用本函数判定（未显示 ⟺ 禁用）——
 * 修改判定逻辑时需同步核对 Options.vue 的文案语义。
 */
export function isReshowDisabled(coachTipDone: boolean, shortcutHintDone: boolean): boolean {
  return !coachTipDone && !shortcutHintDone
}
