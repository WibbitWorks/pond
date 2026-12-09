import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../../api'
import { mountWithVuetify } from '../../testing/mountWithVuetify'
import UpdateNotice from './UpdateNotice.vue'

vi.mock('../../api', async (original) => ({
  ...(await original<typeof import('../../api')>()),
  api: vi.fn(),
}))
beforeEach(() => {
  vi.mocked(api).mockReset()
})

const status = (over = {}) => ({
  enabled: true,
  current: '1.0.0',
  latest: '1.1.0',
  available: true,
  notesUrl: 'https://github.com/WibbitWorks/pond/releases/tag/1.1.0',
  ...over,
})

describe('UpdateNotice', () => {
  /**
   * Inputs:   the server reports 1.1.0 available while 1.0.0 runs
   * Expected: the notice names both versions and links to the release notes in a new tab
   */
  it('shows a newer release with its link', async () => {
    vi.mocked(api).mockResolvedValue(status())
    const w = mountWithVuetify(UpdateNotice)
    await flushPromises()
    expect(w.text()).toContain('Pond 1.1.0 is available')
    expect(w.text()).toContain('1.0.0')
    const a = w.find('a')
    expect(a.attributes('href')).toBe('https://github.com/WibbitWorks/pond/releases/tag/1.1.0')
    expect(a.attributes('rel')).toContain('noopener')
  })

  /**
   * Inputs:   the server reports nothing newer
   * Expected: nothing is shown
   */
  it('stays quiet when up to date', async () => {
    vi.mocked(api).mockResolvedValue(status({ available: false, latest: '1.0.0', notesUrl: null }))
    const w = mountWithVuetify(UpdateNotice)
    await flushPromises()
    expect(w.find('[data-test="update-notice"]').exists()).toBe(false)
  })

  /**
   * Inputs:   the request fails (offline, or not an admin any more)
   * Expected: nothing is shown and no error escapes
   */
  it('stays quiet when the request fails', async () => {
    vi.mocked(api).mockRejectedValue(new Error('offline'))
    const w = mountWithVuetify(UpdateNotice)
    await flushPromises()
    expect(w.find('[data-test="update-notice"]').exists()).toBe(false)
  })
})
