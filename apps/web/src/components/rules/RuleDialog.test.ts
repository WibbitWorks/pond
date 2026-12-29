import type { AccountView, RuleView } from '@pond/shared'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useSpacesStore } from '../../stores/spaces'
import { mountWithVuetify } from '../../testing/mountWithVuetify'
import RuleDialog from './RuleDialog.vue'

const apiMock = vi.fn()
vi.mock('../../api', async (orig) => ({
  ...(await orig<typeof import('../../api')>()),
  api: (...a: unknown[]) => apiMock(...a),
}))

const accounts = [
  { id: 'a1', name: 'Checking' },
  { id: 'a2', name: 'Visa' },
] as AccountView[]
const text = (value: string) => ({
  type: 'text' as const,
  field: 'description' as const,
  op: 'contains' as const,
  value,
})
const saved: RuleView = {
  id: 'r1',
  spaceId: 's1',
  name: 'Errands',
  priority: 100,
  enabled: true,
  match: 'any',
  conditions: [{ type: 'account', accountId: 'a2' }, text('market'), text('gas')],
  actions: [{ type: 'set_payee', payee: 'Errand' }],
}

describe('<RuleDialog />', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    useSpacesStore().spaces = [
      { id: 's1', name: 'Home', type: 'personal', currency: 'USD', role: 'owner' },
    ]
    apiMock.mockReset()
    apiMock.mockImplementation((path: string) =>
      Promise.resolve(path.includes('/existing') ? { count: 0 } : { rule: saved }),
    )
    // Vuetify places dialogs with this, and the test page doesn't have it.
    vi.stubGlobal('visualViewport', new EventTarget())
  })

  /**
   * Function: editing and saving a rule
   * Inputs:   a saved rule for one account with two conditions joined by "any", saved unchanged
   * Expected: the account is not shown as a condition row; "Any of these" is offered; the rule is
   *           sent back with its account, both conditions and match "any"
   */
  it('keeps the chosen accounts and "any" when a rule is saved again', async () => {
    const w = mountWithVuetify(RuleDialog, {
      props: { modelValue: false, rule: saved, accounts, categories: [] },
    })
    await w.setProps({ modelValue: true })
    await flushPromises()
    expect(document.body.textContent).toContain('Any of these')
    expect(document.querySelectorAll('[aria-label="Remove condition"]')).toHaveLength(2)
    document.querySelector('form')!.dispatchEvent(new Event('submit'))
    await flushPromises()
    const [path, options] = apiMock.mock.calls[0] as [string, { body: unknown }]
    expect(path).toBe('/api/spaces/s1/rules/r1')
    expect(options.body).toMatchObject({ match: 'any', conditions: saved.conditions })
    w.unmount()
  })
})
