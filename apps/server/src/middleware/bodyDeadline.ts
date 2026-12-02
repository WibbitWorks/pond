import type { RequestHandler } from 'express'

/**
 * A request that is slow to send its body is cut off after this long. Node's own limit applies to
 * the whole server, so it can't allow a big backup upload without allowing an hour for every
 * other request too; this one is set per request instead (docs/security-review.md, item 2).
 */
export const BODY_DEADLINE_MS = 5 * 60_000

/**
 * A long upload may take as long as it needs, as long as bytes keep arriving. One that sends
 * nothing for this long is cut off, so a stalled upload can't hold the backup lock.
 */
export const UPLOAD_STALL_MS = 60_000

/** Uploads that may legitimately take long: a backup file sent over Wi-Fi. */
export const LONG_UPLOAD_PATHS = new Set([
  '/api/backups/restore/upload',
  '/api/setup/restore/upload',
])

export function bodyDeadline(
  ms = BODY_DEADLINE_MS,
  longPaths: ReadonlySet<string> = LONG_UPLOAD_PATHS,
  stallMs = UPLOAD_STALL_MS,
): RequestHandler {
  return (req, res, next) => {
    const path = req.originalUrl.split('?')[0]!
    if (req.method === 'POST' && longPaths.has(path)) {
      // Watches the connection's byte count rather than listening to the body, which would
      // start the stream before the route is ready for it.
      let seen = req.socket.bytesRead
      let lastChange = Date.now()
      const watch = setInterval(
        () => {
          if (req.complete) return clearInterval(watch)
          if (req.socket.bytesRead !== seen) {
            seen = req.socket.bytesRead
            lastChange = Date.now()
          } else if (Date.now() - lastChange >= stallMs) req.destroy()
        },
        Math.max(10, Math.floor(stallMs / 4)),
      )
      watch.unref?.()
      res.on('close', () => clearInterval(watch))
      return next()
    }
    const timer = setTimeout(() => {
      if (!req.complete) req.destroy()
    }, ms)
    timer.unref?.()
    res.on('close', () => clearTimeout(timer))
    next()
  }
}

/** For the one route that reads a large body: nothing is read from someone who hasn't signed in. */
export const signedInOnly: RequestHandler = (req, res, next) => {
  if (!req.auth) return void res.status(401).json({ error: 'unauthenticated' })
  next()
}
