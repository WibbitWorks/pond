import express, { type ErrorRequestHandler, type Express } from 'express'
import helmet from 'helmet'
import type { AppContext } from './context.js'
import { csrfGuard, sessionMiddleware } from './middleware/auth.js'
import { bodyDeadline, signedInOnly } from './middleware/bodyDeadline.js'
import { auditRouter } from './routes/audit.js'
import { authRouter } from './routes/auth.js'
import { backupsRouter, setupRestoreRouter } from './routes/backups.js'
import { connectionsRouter } from './routes/connections.js'
import { healthRouter } from './routes/health.js'
import { spacesRouter } from './routes/spaces.js'
import { padsAdminRouter } from './routes/pads.js'
import { updateRouter } from './routes/update.js'
import { usersRouter } from './routes/users.js'
import { webRouter } from './web.js'

/** Kept equal to every package.json by version.test.ts, and to the release tag by the release workflow. */
export const VERSION = '0.9.0'

export type { AppContext }

const UNREADABLE: Record<number, string> = {
  413: 'request_too_large',
  415: 'unsupported_content_type',
}

export function createApp(ctx: AppContext): Express {
  const app = express()
  app.disable('x-powered-by')
  // Caddy (a separate container on a private network) terminates TLS in front of us.
  app.set('trust proxy', 'uniquelocal')
  // HSTS covers every port on a host name, so it could break another app on the same machine.
  // Off unless turned on, and never covering subdomains (docs/ship-design.md, decision 16).
  app.use(
    helmet({
      // Helmet's defaults, except that styles and fonts may only come from Pond itself
      // (docs/security-review.md, item 1). Vuetify writes inline styles, so those stay allowed.
      contentSecurityPolicy: {
        directives: {
          ...helmet.contentSecurityPolicy.getDefaultDirectives(),
          'style-src': ["'self'", "'unsafe-inline'"],
          'font-src': ["'self'", 'data:'],
        },
      },
      strictTransportSecurity: ctx.hsts
        ? { maxAge: 365 * 24 * 60 * 60, includeSubDomains: false }
        : false,
    }),
  )
  app.use('/api', bodyDeadline())
  // Nothing from the API may be kept by a browser: on a shared computer it would outlive sign-out.
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store')
    next()
  })

  // Unauthenticated by design: liveness only, no data.
  app.use('/api/health', healthRouter())

  app.use('/api', sessionMiddleware(ctx.repos, ctx.now), csrfGuard)

  // CSV uploads are sent as JSON text and can be several MB, and only someone signed in may send
  // one; everything else stays small. (Signing in is checked before any of the body is read.)
  app.use('/api/spaces/:spaceId/imports', signedInOnly, express.json({ limit: '7mb' }))
  app.use(express.json({ limit: '1mb' }))

  // Every route below is deny-by-default: it declares requireAuth / requireAdmin / the Space
  // router itself. Only setup status/creation and login are open, and each is guarded inside.
  app.use('/api', authRouter(ctx))
  app.use('/api/setup/restore', setupRestoreRouter(ctx))
  app.use('/api/backups', backupsRouter(ctx))
  app.use('/api/users', usersRouter(ctx))
  app.use('/api/spaces', spacesRouter(ctx))
  app.use('/api/audit-log', auditRouter(ctx))
  app.use('/api/connections', connectionsRouter(ctx))
  app.use('/api/lilypads', padsAdminRouter(ctx))
  app.use('/api/update', updateRouter(ctx))

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'not_found' })
  })

  // After /api, so an API address can never be answered with a page.
  if (ctx.webDir) app.use(webRouter(ctx.webDir))

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    // A request that couldn't be read (broken JSON, too large, an unknown encoding or address)
    // is the sender's mistake. The reader's message quotes what it choked on, which may be a
    // password, so only the kind of error is ever logged.
    const status: unknown = err?.status
    if (typeof status === 'number' && status >= 400 && status < 500) {
      ctx.log.debug({ err: { name: err?.name }, status }, 'unreadable request')
      return void res.status(status).json({ error: UNREADABLE[status] ?? 'bad_request' })
    }
    ctx.log.error({ err: { name: err?.name, message: err?.message } }, 'unhandled error')
    // Never return stack traces or internals to the client.
    res.status(500).json({ error: 'internal_error' })
  }
  app.use(onError)
  return app
}
