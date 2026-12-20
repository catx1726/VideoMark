import { beforeEach, describe, expect, it } from 'vitest'
import { MAX_DEPTH, VideoJumpHistoryManager } from '../contentScripts/videoJumpHistory'

describe('videoJumpHistory (AC-1: 栈语义)', () => {
  let manager: VideoJumpHistoryManager

  beforeEach(() => {
    manager = new VideoJumpHistoryManager()
  })

  it('should_start_with_zero_depth', () => {
    expect(manager.depth).toBe(0)
  })

  it('should_push_and_increase_depth', () => {
    manager.push(10.5)
    manager.push(22.3)
    expect(manager.depth).toBe(2)
  })

  it('should_pop_in_lifo_order', () => {
    manager.push(10)
    manager.push(20)
    expect(manager.pop()).toBe(20)
    expect(manager.pop()).toBe(10)
    expect(manager.depth).toBe(0)
  })

  it('should_return_undefined_when_popping_empty_stack', () => {
    expect(manager.pop()).toBeUndefined()
    expect(manager.depth).toBe(0)
  })

  it(`should_trim_oldest_when_exceeding_max_depth_${MAX_DEPTH}`, () => {
    for (let t = 0; t < MAX_DEPTH + 10; t++)
      manager.push(t)

    expect(manager.depth).toBe(MAX_DEPTH)
    // 最底层（最早入栈的 0..9）应被丢弃
    expect(manager.pop()).toBe(MAX_DEPTH + 9)
  })

  it('should_clear_all_history', () => {
    manager.push(1)
    manager.push(2)
    manager.clear()
    expect(manager.depth).toBe(0)
    expect(manager.pop()).toBeUndefined()
  })

  it('should_keep_zero_timestamp_as_valid_jump_point', () => {
    manager.push(0)
    expect(manager.depth).toBe(1)
    expect(manager.pop()).toBe(0)
  })
})
