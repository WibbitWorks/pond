/**
 * A revealed tax ID goes back to hidden after this long, or at once if the browser tab is put in
 * the background. Showing it again needs no new password while the re-check is still recent
 * (docs/security.md, "Password re-check").
 */
export const REVEAL_MS = 30_000

export interface AutoHide {
  /** Starts (or restarts) the countdown. */
  start(): void
  /** Stops it without hiding anything. */
  stop(): void
}

/** `page` is the document, or a stand-in in tests. */
export function createAutoHide(
  hide: () => void,
  ms = REVEAL_MS,
  page: Pick<Document, 'addEventListener' | 'removeEventListener'> & {
    hidden?: boolean
  } = document,
): AutoHide {
  let timer: ReturnType<typeof setTimeout> | undefined
  const onVisibility = () => {
    if (page.hidden) {
      stop()
      hide()
    }
  }
  function stop(): void {
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
    page.removeEventListener('visibilitychange', onVisibility)
  }
  return {
    start() {
      stop()
      page.addEventListener('visibilitychange', onVisibility)
      timer = setTimeout(() => {
        stop()
        hide()
      }, ms)
    },
    stop,
  }
}
