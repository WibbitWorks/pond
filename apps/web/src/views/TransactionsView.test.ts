import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { api } from '../api'
import { useSpacesStore } from '../stores/spaces'
import { mountWithVuetify } from '../testing/mountWithVuetify'
import TransactionsView from './TransactionsView.vue'

vi.mock('../api', async (original) => ({
  ...(await original<typeof import('../api')>()),
  api: vi.fn(),
}))

const home = { id: 's1', name: 'Home', type: 'personal', currency: 'USD', role: 'viewer' } as const

const requests = () =>
  vi
    .mocked(api)
    .mock.calls.map((c) => c[0] as string)
    .filter((p) => p.includes('/transactions?'))

async function open(at: string) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/transactions', component: TransactionsView }],
  })
  await router.push(at)
  const w = mountWithVuetify(TransactionsView, { global: { plugins: [router] } })
  await flushPromises()
  return { w, router }
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.mocked(api).mockReset()
  vi.mocked(api).mockImplementation((async (path: string) => {
    if (path.includes('/accounts'))
      return { accounts: [{ id: 'a1', name: 'Old savings', currency: 'USD', archived: true }] }
    if (path.includes('/categories')) return { categories: [] }
    return { transactions: [], total: 0 }
  }) as typeof api)
})

describe('the Transactions page', () => {
  /**
   * Function: the account named in the address
   * Inputs:   open /transactions?accountId=a1, where a1 is an archived account
   * Expected: only that account's transactions are requested, and the filter names the account
   */
  it('filters to the account in the address', async () => {
    useSpacesStore().spaces = [{ ...home }]
    const { w } = await open('/transactions?accountId=a1')
    expect(requests()).toHaveLength(1)
    expect(requests()[0]).toContain('accountId=a1')
    expect(w.text()).toContain('Old savings')
  })

  /**
   * Function: opening the address before the Spaces have loaded (a page reload)
   * Inputs:   open /transactions?accountId=a1 with no Spaces, then the Space arrives
   * Expected: the account filter is kept
   */
  it('keeps the account filter when the Space loads late', async () => {
    await open('/transactions?accountId=a1')
    useSpacesStore().spaces = [{ ...home }]
    await flushPromises()
    expect(requests().at(-1)).toContain('accountId=a1')
  })

  /**
   * Function: the category and dates named in the address, as linked from a report
   * Inputs:   open /transactions with categoryId=none, from, to and spending=1, then /transactions
   * Expected: the list is asked for with all four, says it shows only what Spending counts, and
   *           asks for everything once the address is plain again
   */
  it('takes a report’s category and dates from the address', async () => {
    useSpacesStore().spaces = [{ ...home }]
    const { w, router } = await open(
      '/transactions?categoryId=none&from=2030-01-01&to=2030-01-31&spending=1',
    )
    expect(requests()[0]).toContain('categoryId=none&spending=1&from=2030-01-01&to=2030-01-31')
    expect(w.text()).toContain('Only what Spending counts')
    await router.push('/transactions')
    await vi.waitFor(() => expect(requests()).toHaveLength(2))
    expect(requests()[1]).not.toMatch(/categoryId|spending|from=|to=/)
  })

  /**
   * Function: leaving the account filter through the address
   * Inputs:   open /transactions?accountId=a1, then go to /transactions (the sidebar link)
   * Expected: all transactions are requested again
   */
  it('drops the filter when the address no longer names an account', async () => {
    useSpacesStore().spaces = [{ ...home }]
    const { router } = await open('/transactions?accountId=a1')
    await router.push('/transactions')
    await vi.waitFor(() => expect(requests()).toHaveLength(2))
    expect(requests()[1]).not.toContain('accountId')
  })
})
