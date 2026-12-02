import { Router } from 'express'
import { healthSchema, type Health } from '@pond/shared'

/** Liveness only: no version or schema number, since anyone can call it. */
export function healthRouter(): Router {
  const r = Router()
  r.get('/', (_req, res) => {
    const body: Health = healthSchema.parse({ status: 'ok' })
    res.json(body)
  })
  return r
}
