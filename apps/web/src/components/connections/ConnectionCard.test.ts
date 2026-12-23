import type { ConnectionView } from '@pond/shared'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { VSelect } from 'vuetify/components'
import { useSpacesStore } from '../../stores/spaces'
import { mountWithVuetify } from '../../testing/mountWithVuetify'
import ConnectionCard from './ConnectionCard.vue'

// The network is replaced by a mock `api`: these tests check what the card shows and sends.
const apiMock = vi.fn()
vi.mock('../../api', async (orig) => ({
  ...(await orig<typeof import('../../api')>()),
  api: (...a: unknown[]) => apiMock(...a),
}))

const connection = (over: Partial<ConnectionView> = {}): ConnectionView => ({
  id: 'c1',
  label: 'My bank',
  status: 'active',
  lastSyncedAt: null,
  lastError: null,
  accounts: [
    {
      id: 'a1',
      name: 'Everyday Checking',
      type: 'checking',
      currency: 'USD',
      institutionName: 'Test Bank',
      primarySpaceId: null,
      syncEnabled: false,
      hidden: true,
    },
  ],
  ...over,
})
const mountCard = (c: ConnectionView) => {
  const spaces = useSpacesStore()
  spaces.spaces = [
    { id: 'space-home', name: 'Home', type: 'personal', currency: 'USD', role: 'owner' },
  ]
  return mountWithVuetify(ConnectionCard, { props: { connection: c } })
}

describe('<ConnectionCard :connection />', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    apiMock.mockReset()
  })

  /**
   * Function: ConnectionCard (SimpleFIN link)
   * Inputs:   a connection with a bank warning; then one with no error; then a disconnected one
   *           with an old error
   * Expected: only the first links to SimpleFIN, in a new tab without referrer or opener
   */
  it('links to SimpleFIN when the connection has a problem', () => {
    const link = 'a[href="https://bridge.simplefin.org/simplefin"]'
    const lastError = 'Connection to Test Bank may need attention. Auth required'
    const a = mountCard(connection({ status: 'error', lastError })).get(link)
    expect(a.text()).toBe('Open SimpleFIN')
    expect(a.attributes('target')).toBe('_blank')
    expect(a.attributes('rel')).toBe('noopener noreferrer')
    expect(mountCard(connection()).find(link).exists()).toBe(false)
    expect(
      mountCard(connection({ status: 'revoked', lastError }))
        .find(link)
        .exists(),
    ).toBe(false)
  })

  /**
   * Function: ConnectionCard (display)
   * Inputs:   an active connection never synced, with one unassigned account; then one with an
   *           error and a last-error message
   * Expected: shows "Connected", "Last synced: Never", the account name and the hint to choose a
   *           Space; the error one shows "Needs attention" and the message
   */
  it('shows status, accounts, and a hint for unassigned accounts', () => {
    const ok = mountCard(connection())
    expect(ok.text()).toContain('Connected')
    expect(ok.text()).toContain('Last synced: Never')
    expect(ok.text()).toContain('Everyday Checking')
    expect(ok.text()).toContain('Choose a Space for each account')
    const bad = mountCard(
      connection({ status: 'error', lastError: 'Please sign in to your bank again' }),
    )
    expect(bad.text()).toContain('Needs attention')
    expect(bad.text()).toContain('Please sign in to your bank again')
  })

  /**
   * Function: ConnectionCard (assigning a Space)
   * Inputs:   the admin picks "Home" for the account
   * Expected: sends PATCH /api/connections/c1/accounts/a1 with primarySpaceId "space-home", shows
   *           the "Use Sync now" notice, and tells the parent to refresh
   */
  it('saves a chosen Space and prompts to sync', async () => {
    apiMock.mockResolvedValue({})
    const w = mountCard(connection())
    await w.findComponent(VSelect).vm.$emit('update:modelValue', 'space-home')
    await flushPromises()
    expect(apiMock).toHaveBeenCalledWith('/api/connections/c1/accounts/a1', {
      method: 'PATCH',
      body: { primarySpaceId: 'space-home' },
    })
    expect(w.text()).toContain('Sync now')
    expect(w.emitted('changed')).toBeTruthy()
  })

  /**
   * Function: ConnectionCard (matching an account made by hand)
   * Inputs:   an account that could be "Old checking" in Home; the admin picks that
   * Expected: nothing is sent until "Match them" is pressed; then POST .../a1/match
   */
  it('asks before matching a bank account to one made by hand', async () => {
    // Vuetify places dialogs with this, and the test page doesn't have it.
    vi.stubGlobal('visualViewport', new EventTarget())
    apiMock.mockResolvedValue({})
    const base = connection()
    const account = {
      ...base.accounts[0]!,
      matches: [{ id: 'm1', name: 'Old checking', spaceId: 'space-home' }],
    }
    const w = mountCard({ ...base, accounts: [account] })
    const select = w.findComponent(VSelect)
    expect(select.props('items')).toContainEqual({
      title: 'It\'s my "Old checking" (Home)',
      value: 'match:m1',
    })
    await select.vm.$emit('update:modelValue', 'match:m1')
    await flushPromises()
    expect(apiMock).not.toHaveBeenCalled()
    const yes = [...document.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Match them'),
    )!
    yes.click()
    await flushPromises()
    expect(apiMock).toHaveBeenCalledWith('/api/connections/c1/accounts/a1/match', {
      method: 'POST',
      body: { existingAccountId: 'm1' },
    })
    w.unmount()
  })

  /**
   * Function: ConnectionCard (disconnect needs confirmation)
   * Inputs:   the Disconnect button clicked once, then again
   * Expected: the first click only asks "Click again to disconnect" and sends nothing; the second
   *           sends DELETE /api/connections/c1 and emits "removed"
   */
  it('asks for a second click before disconnecting', async () => {
    apiMock.mockResolvedValue({ ok: true })
    const w = mountCard(connection())
    const btn = () => w.findAll('button').find((b) => /disconnect/i.test(b.text()))!
    await btn().trigger('click')
    expect(apiMock).not.toHaveBeenCalled()
    expect(btn().text()).toContain('Click again')
    await btn().trigger('click')
    await flushPromises()
    expect(apiMock).toHaveBeenCalledWith('/api/connections/c1', { method: 'DELETE' })
    expect(w.emitted('removed')).toBeTruthy()
  })

  /**
   * Function: ConnectionCard (what disconnecting can and can't do)
   * Inputs:   a live connection, then a disconnected one with no accounts, then a disconnected one
   *           that still has accounts
   * Expected: the live one says SimpleFIN must also be told, in the person's own account; the
   *           empty disconnected one offers "Remove from list" (DELETE, then "removed"); the one with
   *           accounts offers no removal and says its history is kept
   */
  it('explains disconnecting, and lets an empty disconnected bank be removed', async () => {
    const live = mountCard(connection())
    expect(live.text()).toContain("SimpleFIN doesn't let apps cancel it")

    apiMock.mockResolvedValue({ ok: true, removed: true })
    const empty = mountCard(connection({ status: 'revoked', accounts: [] }))
    const remove = empty.findAll('button').find((b) => b.text() === 'Remove from list')!
    expect(empty.findAll('button').some((b) => /disconnect/i.test(b.text()))).toBe(false)
    await remove.trigger('click')
    await flushPromises()
    expect(apiMock).toHaveBeenCalledWith('/api/connections/c1', { method: 'DELETE' })
    expect(empty.emitted('removed')).toBeTruthy()

    const kept = mountCard(connection({ status: 'revoked' }))
    expect(kept.findAll('button').some((b) => b.text() === 'Remove from list')).toBe(false)
    expect(kept.text()).toContain('already imported is kept')
  })

  /**
   * Function: ConnectionCard (linked, but the account list didn't come back)
   * Inputs:   an active connection with no accounts and an error; then Try again clicked
   * Expected: shows "Connected, couldn't list the accounts", the reason, that no new token is
   *           needed, and no Sync now; Try again sends POST /api/connections/c1/discover and tells
   *           the parent to refresh; there is no "Find new accounts" button
   */
  it('keeps a connection whose account list failed, and offers Try again', async () => {
    apiMock.mockResolvedValue({
      discovery: { found: 2, added: 2 },
      connection: connection(),
    })
    const w = mountCard(
      connection({ accounts: [], lastError: 'SimpleFIN answered with status 400: Bad request' }),
    )
    expect(w.text()).toContain("Connected, couldn't list the accounts")
    expect(w.text()).toContain('status 400: Bad request')
    expect(w.text()).toContain("don't need a new token")
    const buttons = () => w.findAll('button').map((b) => b.text())
    expect(buttons().some((t) => t.includes('Sync now'))).toBe(false)
    expect(buttons().some((t) => t.includes('Find new accounts'))).toBe(false)
    await w
      .findAll('button')
      .find((b) => b.text().includes('Try again'))!
      .trigger('click')
    await flushPromises()
    expect(apiMock).toHaveBeenCalledWith('/api/connections/c1/discover', {
      method: 'POST',
      body: {},
    })
    expect(w.text()).toContain('2 accounts found')
    expect(w.emitted('changed')).toBeTruthy()
  })

  /**
   * Function: ConnectionCard (accounts present)
   * Inputs:   an active connection with accounts
   * Expected: offers Sync now, not Try again or "Find new accounts"
   */
  it('offers Sync now, and no separate button to find accounts, once accounts exist', () => {
    const w = mountCard(connection())
    const texts = w.findAll('button').map((b) => b.text())
    expect(texts.some((t) => t.includes('Sync now'))).toBe(true)
    expect(texts.some((t) => t.includes('Try again') || t.includes('Find new'))).toBe(false)
  })
})
