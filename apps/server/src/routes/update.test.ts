import { describe, expect, it } from 'vitest'
import { createApp } from '../app'
import { bootstrapAdmin, Client, createUser, makeEnv } from '../testing/harness'

const status = {
  enabled: true,
  current: '1.0.0',
  latest: '1.1.0',
  available: true,
  notesUrl: 'https://github.com/WibbitWorks/pond/releases/tag/1.1.0',
}
const withUpdate = () => {
  const env = makeEnv()
  const app = createApp({ ...env.ctx, updates: { status: () => status } })
  return { env: { ...env, app }, app }
}

describe('GET /api/update', () => {
  /**
   * Inputs:   the admin, a regular user and nobody signed in
   * Expected: the admin gets the status; the regular user is refused (403); a visitor gets 401
   */
  it('is for admins only', async () => {
    const { env, app } = withUpdate()
    const admin = await bootstrapAdmin(env)
    const adminApp = new Client(app, '10.0.0.1')
    adminApp.jar = admin.client.jar
    const ok = await adminApp.get('/api/update')
    expect(ok.status).toBe(200)
    expect(ok.body).toEqual(status)

    const user = await createUser(env, admin, 'sam')
    const userApp = new Client(app, '10.0.0.2')
    userApp.jar = user.client.jar
    expect((await userApp.get('/api/update')).status).toBe(403)

    expect((await new Client(app, '10.0.0.3').get('/api/update')).status).toBe(401)
  })
})
