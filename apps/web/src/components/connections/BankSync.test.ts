import type { ConnectionView } from '@pond/shared'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api, ApiError } from '../../api'
import { useAuthStore } from '../../stores/auth'
import { mountWithVuetify } from '../../testing/mountWithVuetify'
import BankSync from './BankSync.vue'

// The network is replaced by a mock `api`: these tests check what is shown and sent.
vi.mock('../../api', async (orig) => ({
  ...(await orig<typeof import('../../api')>()),
  api: vi.fn(),
}))

const connection = (
  id: string,
  accountId: string,
  lastError: string | null = null,
): ConnectionView => ({
  id,
  label: id,
  status: 'active',
  lastSyncedAt: '2026-12-16T10:00:00.000Z',
  lastError,
  accounts: [
    {
      id: accountId,
      name: accountId,
      type: 'checking',
      currency: 'USD',
      institutionName: 'Test Bank',
      primarySpaceId: 's1',
      syncEnabled: true,
      hidden: false,
    },
  ],
})

const signIn = (isAdmin: boolean) => {
  useAuthStore().user = {
    id: 'u1',
    username: 'u',
    displayName: 'U',
    isAdmin,
    totpEnabled: true,
  }
}

const mount = async () => {
  const w = mountWithVuetify(BankSync, { props: { accountIds: ['a1', 'a2'] } })
  await flushPromises()
  return w
}

describe('<BankSync :account-ids />', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.mocked(api).mockReset()
  })

  /**
   * Function: BankSync (who sees it)
   * Inputs:   a non-administrator; then an administrator whose only connection feeds an account
   *           that isn't on screen
   * Expected: nothing is shown, and the non-administrator never asks for connections
   */
  it('shows nothing to non-administrators or for unrelated connections', async () => {
    signIn(false)
    expect((await mount()).text()).toBe('')
    expect(api).not.toHaveBeenCalled()

    signIn(true)
    vi.mocked(api).mockResolvedValue({ connections: [connection('c9', 'other')] })
    expect((await mount()).text()).toBe('')
  })

  /**
   * Function: BankSync (Sync now)
   * Inputs:   two connections feeding the accounts on screen, one with a bank warning; its sync
   *           is refused as too soon and the other brings in 3 new transactions
   * Expected: the warning links to SimpleFIN; both are synced; the result and the refusal are
   *           shown, and `synced` is emitted so the page reloads
   */
  it('syncs each connection behind the accounts and reports the outcome', async () => {
    signIn(true)
    const ok = connection('c2', 'a2')
    vi.mocked(api).mockImplementation((async (path: string) => {
      if (path === '/api/connections')
        return { connections: [connection('c1', 'a1', 'Auth required'), ok] }
      if (path === '/api/connections/c1/sync') throw new ApiError(429, 'sync_too_soon')
      return {
        summary: { ok: true, error: null, inserted: 3, updated: 0, removed: 0, newAccounts: 0 },
        connection: ok,
      }
    }) as typeof api)

    const w = await mount()
    expect(w.text()).toContain('Auth required')
    expect(w.get('a').attributes('href')).toBe('https://bridge.simplefin.org/simplefin')
    await w
      .findAll('button')
      .find((b) => b.text() === 'Sync now')!
      .trigger('click')
    await flushPromises()

    expect(api).toHaveBeenCalledWith('/api/connections/c1/sync', { method: 'POST', body: {} })
    expect(api).toHaveBeenCalledWith('/api/connections/c2/sync', { method: 'POST', body: {} })
    expect(w.text()).toContain('Synced: 3 new, 0 updated, 0 removed.')
    expect(w.text()).toContain('synced a moment ago')
    expect(w.emitted('synced')).toHaveLength(1)
  })
})
