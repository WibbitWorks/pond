import express from 'express'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { bodyDeadline } from './bodyDeadline'

let server: http.Server | undefined
afterEach(() => void server?.close())

/** Starts a tiny app on a real port, and returns a way to open a request that never finishes. */
async function start(longPaths: string[]) {
  const app = express()
  app.use(bodyDeadline(100, new Set(longPaths), 200))
  app.use(express.raw({ type: () => true }), (_req, res) => void res.send('done'))
  server = http.createServer(app)
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r))
  const port = (server.address() as AddressInfo).port
  /** Sends the start of a body, then waits; resolves with what happened to the connection. */
  return (path: string, waitMs: number, keepSendingEveryMs = 0) =>
    new Promise<'cut off' | 'still open'>((resolve) => {
      const req = http.request({
        port,
        host: '127.0.0.1',
        path,
        method: 'POST',
        headers: { 'content-length': '100' },
      })
      req.on('error', () => resolve('cut off'))
      req.on('response', () => resolve('cut off'))
      req.write('partial')
      if (keepSendingEveryMs) {
        const t = setInterval(() => req.write('x'), keepSendingEveryMs)
        setTimeout(() => clearInterval(t), waitMs)
      }
      setTimeout(() => {
        resolve('still open')
        req.destroy()
      }, waitMs)
    })
}

describe('bodyDeadline(ms, longPaths)', () => {
  /**
   * Function: bodyDeadline
   * Inputs:   a POST that sends 7 of 100 bytes and stops, to an ordinary path; then the same to a
   *           path on the long-upload list
   * Expected: the ordinary request's connection is cut off after the deadline; the long-upload
   *           one is still open after the same wait
   */
  it('cuts off a slow body, except on the long-upload paths', async () => {
    const send = await start(['/api/long'])
    expect(await send('/api/ordinary', 600)).toBe('cut off')
    expect(await send('/api/long', 100)).toBe('still open')
  })

  /**
   * Function: bodyDeadline stall timeout on a long-upload path
   * Inputs:   a POST to a long-upload path that sends 7 of 100 bytes then stops (stall limit
   *           200 ms); and one that keeps sending a byte every 50 ms for 600 ms
   * Expected: the stalled one is cut off; the one that keeps sending is still open
   */
  it('cuts off a stalled long upload but not one that keeps sending', async () => {
    const send = await start(['/api/long'])
    expect(await send('/api/long', 1500)).toBe('cut off')
    expect(await send('/api/long', 600, 50)).toBe('still open')
  })
})
