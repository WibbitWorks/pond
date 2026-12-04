/** Where to send someone whose session ended, so signing in brings them back. */
export const signInAddress = (current: string): string =>
  current === '/' || current.startsWith('/login')
    ? '/login'
    : `/login?next=${encodeURIComponent(current)}`

/**
 * Leaves the page for the sign-in screen when a signed-in person's session has ended. A full page
 * load, so nothing from the old session stays in memory or on screen.
 */
export function sessionEndHandler(d: {
  signedIn: () => boolean
  currentPath: () => string
  go: (url: string) => void
}): () => void {
  let leaving = false
  return () => {
    // Signed out already (the first load asks and is refused), or already on the way.
    if (leaving || !d.signedIn()) return
    leaving = true
    d.go(signInAddress(d.currentPath()))
  }
}
