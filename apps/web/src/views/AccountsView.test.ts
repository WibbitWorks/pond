import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { api } from '../api'
import { useSpacesStore } from '../stores/spaces'
import { mountWithVuetify } from '../testing/mountWithVuetify'
import AccountsView from './AccountsView.vue'

vi.mock('../api', async (original) => ({
  ...(await original<typeof import('../api')>()),
  api: vi.fn(),
}))

beforeEach(() => {
  setActivePinia(createPinia())
  vi.mocked(api).mockReset()
  vi.mocked(api).mockImplementation((async () => ({
    accounts: [{ id: 'a1', name: 'Family', type: 'other', currency: 'USD', balanceCents: 218287 }],
  })) as typeof api)
  useSpacesStore().spaces = [
    { id: 's1', name: 'Home', type: 'personal', currency: 'USD', role: 'viewer' },
  ]
})

describe('the Accounts page', () => {
  /**
   * Function: the Transactions button on an account card
   * Inputs:   a viewer opens /accounts with one account, id a1
   * Expected: the card links to /transactions?accountId=a1; no editing buttons are offered
   */
  it('links each account to its transactions, for viewers too', async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:any(.*)', component: { template: '<div/>' } }],
    })
    await router.push('/accounts')
    const w = mountWithVuetify(AccountsView, { global: { plugins: [router] } })
    await flushPromises()
    const link = w.findAll('a').find((a) => a.text() === 'Transactions')
    expect(link?.attributes('href')).toBe('/transactions?accountId=a1')
    expect(w.text()).not.toContain('Record balance')
  })

  /**
   * Function: the Delete button on an account card
   * Inputs:   an editor with two accounts, one deletable with a balance and one not; Delete
   *           pressed, then confirmed
   * Expected: only the deletable one offers Delete; the confirmation mentions net worth; the
   *           account is deleted only after confirming
   */
  it('deletes an empty account after asking', async () => {
    vi.stubGlobal('visualViewport', new EventTarget())
    useSpacesStore().spaces = [
      { id: 's1', name: 'Home', type: 'personal', currency: 'USD', role: 'owner' },
    ]
    const base = { type: 'other', currency: 'USD' }
    vi.mocked(api).mockImplementation((async () => ({
      accounts: [
        { ...base, id: 'a1', name: 'Spare', balanceCents: 100, canDelete: true },
        { ...base, id: 'a2', name: 'Used', balanceCents: null, canDelete: false },
      ],
    })) as typeof api)
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:any(.*)', component: { template: '<div/>' } }],
    })
    await router.push('/accounts')
    const w = mountWithVuetify(AccountsView, { global: { plugins: [router] } })
    await flushPromises()
    const buttons = w.findAll('button').filter((b) => b.text() === 'Delete')
    expect(buttons).toHaveLength(1)
    await buttons[0]!.trigger('click')
    await flushPromises()
    expect(document.body.textContent).toContain('net worth')
    const deletes = () =>
      vi.mocked(api).mock.calls.filter((c) => (c[1] as { method?: string })?.method === 'DELETE')
    expect(deletes()).toHaveLength(0)
    const confirm = [...document.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Delete account',
    )!
    confirm.click()
    await flushPromises()
    expect(deletes()[0]![0]).toBe('/api/spaces/s1/accounts/a1')
    w.unmount()
  })
})
