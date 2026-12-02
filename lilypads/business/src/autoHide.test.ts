import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAutoHide } from './autoHide'

afterEach(() => vi.useRealTimers())

/** A stand-in for the page: an event target with a `hidden` flag. */
function fakePage() {
  const target = new EventTarget()
  return Object.assign(target, { hidden: false }) as EventTarget & { hidden: boolean }
}

describe('createAutoHide(hide, ms, page)', () => {
  /**
   * Function: createAutoHide(...).start
   * Inputs:   a 30-second countdown; time moves on 29 seconds, then 1 more
   * Expected: nothing is hidden at 29 seconds; it is hidden exactly once at 30
   */
  it('hides after the time is up', () => {
    vi.useFakeTimers()
    const hide = vi.fn()
    createAutoHide(hide, 30_000, fakePage()).start()
    vi.advanceTimersByTime(29_000)
    expect(hide).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1_000)
    expect(hide).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(60_000)
    expect(hide).toHaveBeenCalledTimes(1)
  })

  /**
   * Function: createAutoHide(...).start called again
   * Inputs:   start at 0, start again at 20 seconds, then move to 49 seconds and to 50
   * Expected: the second start restarts the clock: nothing at 49 seconds, hidden at 50
   */
  it('restarts the countdown when started again', () => {
    vi.useFakeTimers()
    const hide = vi.fn()
    const auto = createAutoHide(hide, 30_000, fakePage())
    auto.start()
    vi.advanceTimersByTime(20_000)
    auto.start()
    vi.advanceTimersByTime(29_000)
    expect(hide).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1_000)
    expect(hide).toHaveBeenCalledTimes(1)
  })

  /**
   * Function: createAutoHide(...) and the page being put in the background
   * Inputs:   a running countdown; the page becomes hidden after 5 seconds
   * Expected: hidden at once, and not again when the time would have run out
   */
  it('hides at once when the tab goes to the background', () => {
    vi.useFakeTimers()
    const hide = vi.fn()
    const page = fakePage()
    createAutoHide(hide, 30_000, page).start()
    vi.advanceTimersByTime(5_000)
    page.hidden = true
    page.dispatchEvent(new Event('visibilitychange'))
    expect(hide).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(60_000)
    expect(hide).toHaveBeenCalledTimes(1)
  })

  /**
   * Function: createAutoHide(...).stop
   * Inputs:   a running countdown that is stopped at 5 seconds (the person pressed Hide)
   * Expected: nothing is hidden by the timer afterwards
   */
  it('does nothing once stopped', () => {
    vi.useFakeTimers()
    const hide = vi.fn()
    const auto = createAutoHide(hide, 30_000, fakePage())
    auto.start()
    vi.advanceTimersByTime(5_000)
    auto.stop()
    vi.advanceTimersByTime(60_000)
    expect(hide).not.toHaveBeenCalled()
  })
})
