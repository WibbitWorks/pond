import { describe, expect, it } from 'vitest'
import { destination } from './movedTo'

const part = { spaceId: 'b', amountCents: -500, canOpen: true }

describe('destination(part)', () => {
  /**
   * Inputs:   a named Space with and without a category; a Space the person isn't in
   * Expected: "Business · Software", "Business", "another Space"
   */
  it('names the place only when it is known', () => {
    expect(destination({ ...part, spaceName: 'Business', categoryName: 'Software' })).toBe(
      'Business · Software',
    )
    expect(destination({ ...part, spaceName: 'Business', categoryName: null })).toBe('Business')
    expect(destination({ ...part, spaceName: null, categoryName: null })).toBe('another Space')
  })
})
