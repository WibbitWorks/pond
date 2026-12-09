import { Router } from 'express'
import type { AppContext } from '../context.js'
import { requireAdmin, requireAuth } from '../middleware/auth.js'

/** Admins only: whether a newer release is out. Pond never updates itself. */
export function updateRouter(ctx: AppContext): Router {
  const r = Router()
  r.get('/', requireAuth(), requireAdmin, (_req, res) => {
    res.json(ctx.updates.status())
  })
  return r
}
