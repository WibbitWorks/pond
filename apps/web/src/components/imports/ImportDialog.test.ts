import type { AccountView } from '@pond/shared'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useSpacesStore } from '../../stores/spaces'
import { mountWithVuetify } from '../../testing/mountWithVuetify'
import ImportDialog from './ImportDialog.vue'

const apiMock = vi.fn()
vi.mock('../../api', async (orig) => ({
  ...(await orig<typeof import('../../api')>()),
  api: (...a: unknown[]) => apiMock(...a),
}))

const preview = {
  columnCount: 3,
  headers: ['Date', 'What', 'Amount'],
  sampleRows: [],
  suggestedMapping: null,
  rows: ['new', 'new', 'duplicate'].map((status, i) => ({
    rowNumber: i + 1,
    status,
    date: '2030-01-01',
    description: 'x',
    amountCents: -100,
    problem: null,
  })),
  counts: { total: 3, new: 2, duplicate: 1, invalid: 0 },
}
const button = (text: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)

describe('<ImportDialog />', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    useSpacesStore().spaces = [
      { id: 's1', name: 'Home', type: 'personal', currency: 'USD', role: 'owner' },
    ]
    apiMock.mockReset()
    // Vuetify places dialogs with this, and the test page doesn't have it.
    vi.stubGlobal('visualViewport', new EventTarget())
  })

  /**
   * Function: importing straight from the sample
   * Inputs:   a chosen file whose preview has 2 new rows and 1 duplicate; "Import 2 rows" pressed
   *           on the column step while the save is still running, then finished
   * Expected: "Review rows" stays offered; while saving it says how many it is importing; the
   *           import sends no skipped or included rows
   */
  it('imports from the column step and says what it is doing', async () => {
    let finish!: (v: unknown) => void
    apiMock.mockImplementation((path: string) =>
      path.endsWith('/imports/preview')
        ? Promise.resolve({ preview })
        : new Promise((resolve) => (finish = resolve)),
    )
    const w = mountWithVuetify(ImportDialog, {
      props: { modelValue: false, accounts: [{ id: 'a1', name: 'Checking' } as AccountView] },
    })
    await w.setProps({ modelValue: true })
    await flushPromises()
    const input = w.findComponent({ name: 'VFileInput' })
    input.vm.$emit('update:modelValue', new File(['a,b,c'], 'bank.csv'))
    await new Promise((r) => setTimeout(r, 20))
    const form = () => document.querySelector('form')!
    form().dispatchEvent(new Event('submit'))
    await flushPromises()
    expect(button('Review rows')).toBeTruthy()
    expect(button('Import 2 rows')).toBeTruthy()
    form().dispatchEvent(new Event('submit'))
    await flushPromises()
    // The delayed re-read of the columns must not fire in the middle of the import.
    await new Promise((r) => setTimeout(r, 400))
    expect(document.body.textContent).toContain('Importing 2 transactions')
    const sent = apiMock.mock.calls.at(-1)![1] as { body: Record<string, unknown> }
    expect(sent.body).toMatchObject({ skipRows: [], includeDuplicateRows: [] })
    finish({
      result: { imported: 2, rulesApplied: 0, duplicatesSkipped: 1, skipped: 0, invalid: 0 },
    })
    await flushPromises()
    expect(document.body.textContent).toContain('Imported 2 transactions')
    w.unmount()
  })
})
