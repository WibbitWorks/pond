import { describe, expect, it } from 'vitest'
import { matchText, ruleDraft } from './ruleDraft'

describe('matchText(text)', () => {
  /**
   * Inputs:   bank text ending in numbers; numbers in the middle; text that is only a short word
   *           plus a number
   * Expected: trailing numbers are left off; middle ones stay; never cut to under three letters
   */
  it('drops the reference numbers at the end', () => {
    expect(matchText('SQ *COFFEE SHOP #1234')).toBe('SQ *COFFEE SHOP')
    expect(matchText('NETFLIX.COM 866-579-7172 12/01')).toBe('NETFLIX.COM')
    expect(matchText('STORE 42 DOWNTOWN')).toBe('STORE 42 DOWNTOWN')
    expect(matchText('TO 998877')).toBe('TO 998877')
  })
})

describe('ruleDraft({ description, payee, categoryId, spaceId })', () => {
  /**
   * Inputs:   a transaction with a payee and a category
   * Expected: a "payee contains" condition, named after it, that sets that category
   */
  it('prefers the payee and carries the category', () => {
    expect(
      ruleDraft({ description: 'POS 1', payee: 'Acme', categoryId: 'c1', spaceId: null }),
    ).toEqual({
      name: 'Acme',
      conditions: [{ type: 'text', field: 'payee', op: 'contains', value: 'Acme' }],
      actions: [{ type: 'set_category', categoryId: 'c1' }],
    })
  })

  /**
   * Inputs:   no payee, no category; then money placed in another Space
   * Expected: the description is used with no action yet; the second moves it to that Space
   */
  it('falls back to the description and carries a move to another Space', () => {
    const base = { description: 'Claude Subscription', payee: ' ', categoryId: null }
    expect(ruleDraft({ ...base, spaceId: null })).toMatchObject({
      conditions: [{ field: 'description', value: 'Claude Subscription' }],
      actions: [],
    })
    expect(ruleDraft({ ...base, spaceId: 's2' }).actions).toEqual([
      { type: 'move_to_space', spaceId: 's2' },
    ])
  })
})
