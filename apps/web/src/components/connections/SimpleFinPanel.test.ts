import type { ConnectionView } from '@pond/shared'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { mountWithVuetify } from '../../testing/mountWithVuetify'
import ConnectSimpleFinDialog from './ConnectSimpleFinDialog.vue'
import SimpleFinPanel from './SimpleFinPanel.vue'

// The network is replaced by a mock `api`: these tests check what is shown and sent.
const apiMock = vi.fn()
vi.mock('../../api', async (orig) => ({
  ...(await orig<typeof import('../../api')>()),
  api: (...a: unknown[]) => apiMock(...a),
}))

const conn = (over: Partial<ConnectionView> = {}): ConnectionView => ({
  id: 'c1',
  label: 'Andrew',
  status: 'active',
  lastSyncedAt: null,
  lastError: null,
  accounts: [],
  ...over,
})

/** A plain stand-in for the dialog shell, which draws into a layer outside the component. */
const FormDialogStub = defineComponent({
  props: {
    title: { type: String, default: '' },
    submitLabel: { type: String, default: '' },
    submitDisabled: { type: Boolean, default: false },
  },
  emits: ['submit'],
  setup(props, { slots, emit }) {
    return () =>
      h('div', [
        h('h2', props.title),
        slots.default?.(),
        h(
          'button',
          { disabled: props.submitDisabled, onClick: () => emit('submit') },
          props.submitLabel,
        ),
      ])
  },
})

describe('<SimpleFinPanel />', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    apiMock.mockReset()
  })

  /**
   * Function: SimpleFinPanel (nothing linked yet)
   * Inputs:   GET /api/connections returns no connections
   * Expected: the three steps and a "Connect SimpleFIN" button; no "Add another" button, no
   *           per-bank wording
   */
  it('explains the steps when nothing is connected', async () => {
    apiMock.mockResolvedValue({ connections: [] })
    const w = mountWithVuetify(SimpleFinPanel)
    await flushPromises()
    expect(w.text()).toContain('Create a setup token')
    expect(w.text()).toContain('Paste it here')
    expect(w.text()).not.toContain('Add another SimpleFIN account')
    expect(w.text()).not.toContain('Connect a bank')
    const buttons = w.findAll('button').map((b) => b.text())
    expect(buttons).toContain('Connect SimpleFIN')
  })

  /**
   * Function: SimpleFinPanel (one or more linked)
   * Inputs:   two connections, "Andrew" and "Sam's business"
   * Expected: a card for each, an "Add another SimpleFIN account" button, a note that new accounts
   *           appear at the next sync, and no first-time steps
   */
  it('lists every SimpleFIN account and offers to add another', async () => {
    apiMock.mockResolvedValue({
      connections: [conn(), conn({ id: 'c2', label: "Sam's business" })],
    })
    const w = mountWithVuetify(SimpleFinPanel)
    await flushPromises()
    expect(w.text()).toContain('Andrew')
    expect(w.text()).toContain("Sam's business")
    expect(w.text()).toContain('Add another SimpleFIN account')
    expect(w.text()).toContain('next time it syncs')
    expect(w.text()).not.toContain('Paste it here')
  })

  /**
   * Function: SimpleFinPanel (after the dialog connects)
   * Inputs:   the dialog reports a new connection with 2 accounts found; then one with a failed
   *           listing (found null)
   * Expected: "Connected. 2 accounts found. Choose a Space…"; with a failed listing there's no
   *           success message (the card explains)
   */
  it('says how many accounts were found after connecting', async () => {
    apiMock.mockResolvedValue({ connections: [conn()] })
    const w = mountWithVuetify(SimpleFinPanel)
    await flushPromises()
    const dialog = w.findComponent(ConnectSimpleFinDialog)
    dialog.vm.$emit('connected', { connection: conn(), found: 2 })
    await flushPromises()
    expect(w.text()).toContain('Connected. 2 accounts found. Choose a Space')
    dialog.vm.$emit('connected', { connection: conn(), found: null })
    await flushPromises()
    expect(w.text()).not.toContain('accounts found')
  })
})

describe('<ConnectSimpleFinDialog />', () => {
  beforeEach(() => apiMock.mockReset())
  const mountDialog = (first: boolean) =>
    mountWithVuetify(ConnectSimpleFinDialog, {
      props: { modelValue: false, first },
      global: { stubs: { FormDialog: FormDialogStub } },
    })

  /**
   * Function: ConnectSimpleFinDialog (the name)
   * Inputs:   opened for the first SimpleFIN account; then for a later one
   * Expected: the name starts as "SimpleFIN" the first time and empty after that, and is
   *           labelled "Whose SimpleFIN account is this?"
   */
  it('prefills the name only for the first account', async () => {
    const first = mountDialog(true)
    await first.setProps({ modelValue: true })
    expect(first.text()).toContain('Connect SimpleFIN')
    expect((first.find('input[type="text"]').element as HTMLInputElement).value).toBe('SimpleFIN')
    const later = mountDialog(false)
    await later.setProps({ modelValue: true })
    expect((later.find('input[type="text"]').element as HTMLInputElement).value).toBe('')
  })

  /**
   * Function: ConnectSimpleFinDialog (submitting)
   * Inputs:   a setup token and a name, then Connect SimpleFIN; the server lists 2 accounts
   * Expected: POST /api/connections with the trimmed token and name; "connected" is emitted with
   *           found 2; the token is cleared from the form
   */
  it('sends the token once and clears it', async () => {
    apiMock.mockResolvedValue({ connection: conn(), discovery: { found: 2 } })
    const w = mountDialog(true)
    await w.setProps({ modelValue: true })
    await w.find('textarea').setValue('  c2V0dXAtdG9rZW4=  ')
    const submit = w.findAll('button').find((b) => b.text() === 'Connect SimpleFIN')!
    await submit.trigger('click')
    await flushPromises()
    expect(apiMock).toHaveBeenCalledWith('/api/connections', {
      method: 'POST',
      body: { setupToken: 'c2V0dXAtdG9rZW4=', label: 'SimpleFIN' },
    })
    expect(w.emitted('connected')![0]).toEqual([{ connection: conn(), found: 2 }])
    expect((w.find('textarea').element as HTMLTextAreaElement).value).toBe('')
  })
})
