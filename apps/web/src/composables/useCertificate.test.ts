import { flushPromises } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mountWithVuetify } from '../testing/mountWithVuetify'
import CertificateView from '../views/CertificateView.vue'
import { fingerprintOf } from './useCertificate'

// Not a real certificate: the three bytes "abc", whose SHA-256 is well known.
const PEM = '-----BEGIN CERTIFICATE-----\nYWJj\n-----END CERTIFICATE-----\n'
const CODE =
  'BA 78 16 BF 8F 01 CF EA 41 41 40 DE 5D AE 22 23 B0 03 61 A3 96 17 7A 9C B4 10 FF 61 F2 00 15 AD'

const open = async (body: string) => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(body)),
  )
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:any(.*)', component: { template: '<div/>' } }],
  })
  const w = mountWithVuetify(CertificateView, { global: { plugins: [router] } })
  await flushPromises()
  await new Promise((r) => setTimeout(r, 20))
  await flushPromises()
  return w
}

afterEach(() => vi.unstubAllGlobals())

describe('fingerprintOf(pem)', () => {
  /**
   * Inputs:   a PEM holding the bytes "abc"; the web app's own page
   * Expected: the SHA-256 of "abc" as spaced capital pairs; null for anything that isn't a PEM
   */
  it('gives the SHA-256 of a certificate, and nothing for other text', async () => {
    expect(await fingerprintOf(PEM)).toBe(CODE)
    expect(await fingerprintOf('<!doctype html><title>Pond</title>')).toBeNull()
  })
})

describe('the certificate page', () => {
  /**
   * Function: CertificateView
   * Inputs:   an install that serves a certificate
   * Expected: its code is shown, with a plain link to the file (no "download" attribute, so an
   *           iPhone offers to install it)
   */
  it('offers the certificate and shows its code', async () => {
    const w = await open(PEM)
    expect(w.text()).toContain(CODE)
    const link = w.findAll('a').find((a) => a.text().includes('Get the certificate'))!
    expect(link.attributes('href')).toBe('/pond-root.crt')
    expect(link.attributes('download')).toBeUndefined()
  })

  /**
   * Function: CertificateView
   * Inputs:   an install where that address answers with the web app (no Caddy)
   * Expected: it says there is nothing to download, and offers no file
   */
  it('offers nothing where there is no certificate', async () => {
    const w = await open('<!doctype html>')
    expect(w.text()).toContain('no certificate to download')
    expect(w.text()).not.toContain('Get the certificate')
  })
})
