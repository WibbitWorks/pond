import { describe, expect, it } from 'vitest'
import { scrubMeta } from './audit'

describe('scrubMeta(meta)', () => {
  /**
   * Function: scrubMeta
   * Inputs:   a note with a tax ID value under "taxId", "tax_id" and "TaxID", a password, and the
   *           harmless notes "taxIdChanged" and "destination"
   * Expected: the first four values become "[redacted]"; the two harmless notes are kept as given
   */
  it('hides secrets by name and keeps harmless notes', () => {
    expect(
      scrubMeta({
        taxId: '98-7654321',
        tax_id: '98-7654321',
        TaxID: '98-7654321',
        password: 'hunter2',
        taxIdChanged: true,
        destination: 'folder',
      }),
    ).toEqual({
      taxId: '[redacted]',
      tax_id: '[redacted]',
      TaxID: '[redacted]',
      password: '[redacted]',
      taxIdChanged: true,
      destination: 'folder',
    })
  })
})
