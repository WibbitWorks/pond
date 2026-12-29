import { onMounted, ref } from 'vue'

export const CERTIFICATE_PATH = '/pond-root.crt'

/** The SHA-256 fingerprint of a PEM certificate, written the way phones show it. */
export async function fingerprintOf(pem: string): Promise<string | null> {
  const body = /-----BEGIN CERTIFICATE-----([A-Za-z0-9+/=\s]+)-----END CERTIFICATE-----/.exec(pem)
  if (!body) return null
  const der = Uint8Array.from(atob(body[1]!.replace(/\s/g, '')), (c) => c.charCodeAt(0))
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', der))
  return Array.from(hash, (b) => b.toString(16).padStart(2, '0').toUpperCase()).join(' ')
}

/**
 * Pond's certificate, where there is one to download. Caddy serves it on a home install; in
 * development or behind another HTTPS setup the address shows the web app instead, and
 * `fingerprint` stays null.
 */
export function useCertificate() {
  const fingerprint = ref<string | null>(null)
  const checked = ref(false)
  onMounted(async () => {
    try {
      const r = await fetch(CERTIFICATE_PATH, { cache: 'no-store' })
      if (r.ok) fingerprint.value = await fingerprintOf(await r.text())
    } catch {
      // No certificate to offer.
    } finally {
      checked.value = true
    }
  })
  return { fingerprint, checked }
}
