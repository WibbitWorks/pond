import { describe, expect, it } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { useSpaceSwitches } from './spaceSwitches'

describe('useSpaceSwitches(activeId)', () => {
  /**
   * Function: useSpaceSwitches
   * Inputs:   the chosen Space goes: none, "a" (first load), "b", "b" again, none (sign out), "a"
   * Expected: only the change from "a" to "b" counts: 0, 0, 1, 1, 1, 1
   */
  it('counts only a change from one Space to another', async () => {
    const scope = effectScope()
    const active = ref<string | null>(null)
    const switches = scope.run(() => useSpaceSwitches(() => active.value))!
    const seen = [switches.value]
    for (const next of ['a', 'b', 'b', null, 'a']) {
      active.value = next
      await nextTick()
      seen.push(switches.value)
    }
    expect(seen).toEqual([0, 0, 1, 1, 1, 1])
    scope.stop()
  })
})
