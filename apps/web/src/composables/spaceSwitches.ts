import { ref, watch, type Ref } from 'vue'

/**
 * Counts changes from one chosen Space to another. The page is keyed on it, so switching Space
 * starts the page again: nothing from the old Space stays on screen, and an answer that arrives
 * late goes to the page that is gone. (The first Space to load is not a switch.)
 */
export function useSpaceSwitches(activeId: () => string | null | undefined): Ref<number> {
  const switches = ref(0)
  watch(activeId, (id, before) => {
    if (id && before && id !== before) switches.value++
  })
  return switches
}
