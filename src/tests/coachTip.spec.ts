import { describe, expect, it } from 'vitest'
import { isReshowDisabled, shouldShowCoachTip } from '../logic/coachTip'

describe('shouldShowCoachTip（首次成功标记触发，静默用户视为已学会）', () => {
  it('first_mark_with_popup_should_show_tip', () => {
    expect(shouldShowCoachTip({ markSucceeded: true, isSilentMark: false, coachTipDone: false })).toBe(true)
  })

  it('silent_mark_should_not_show_tip', () => {
    expect(shouldShowCoachTip({ markSucceeded: true, isSilentMark: true, coachTipDone: false })).toBe(false)
  })

  it('already_done_should_not_show_again', () => {
    expect(shouldShowCoachTip({ markSucceeded: true, isSilentMark: false, coachTipDone: true })).toBe(false)
  })

  it('failed_mark_should_not_show', () => {
    expect(shouldShowCoachTip({ markSucceeded: false, isSilentMark: false, coachTipDone: false })).toBe(false)
  })
})

describe('isReshowDisabled（Options 重新显示按钮，双用途：状态文案同用）', () => {
  it('both_undone_should_disable', () => {
    expect(isReshowDisabled(false, false)).toBe(true)
  })

  it('any_done_should_enable', () => {
    expect(isReshowDisabled(true, false)).toBe(false)
    expect(isReshowDisabled(false, true)).toBe(false)
    expect(isReshowDisabled(true, true)).toBe(false)
  })
})
