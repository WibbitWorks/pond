import { describe, expect, it } from 'vitest'
import { applyRuleToForm, type RuleTarget } from './applyRule'

const form = (over: Partial<RuleTarget> = {}): RuleTarget => ({
  payee: '',
  cents: 500,
  splitMode: false,
  simpleCategory: null,
  simpleReimbursable: false,
  rows: [],
  ...over,
})
const split = (spaceId: string, categoryId: string | null = null) => ({
  spaceId,
  categoryId,
  cents: 500,
  memo: '',
  reimbursable: false,
})

describe('applyRuleToForm(form, actions, activeSpaceId)', () => {
  /**
   * Inputs:   a plain form; rules setting a category and payee, and marking reimbursable
   * Expected: the form carries all three, still as one plain category
   */
  it('fills in category, payee and reimbursable', () => {
    const out = applyRuleToForm(
      form(),
      [
        { type: 'set_payee', payee: 'Acme' },
        { type: 'set_category', categoryId: 'c1' },
        { type: 'mark_reimbursable' },
      ],
      'home',
    )
    expect(out).toMatchObject({
      payee: 'Acme',
      splitMode: false,
      simpleCategory: 'c1',
      simpleReimbursable: true,
    })
  })

  /**
   * Inputs:   a form categorized "old"; a rule moving it to Space "biz" with a category there,
   *           then one without a category
   * Expected: one split in "biz" for the whole amount; the old Space's category isn't carried over
   */
  it('moves the whole amount to the other Space', () => {
    const start = form({ simpleCategory: 'old' })
    const move = { type: 'move_to_space' as const, spaceId: 'biz' }
    expect(
      applyRuleToForm(start, [move, { type: 'set_category', categoryId: 'b1' }], 'home'),
    ).toMatchObject({ splitMode: true, rows: [split('biz', 'b1')] })
    expect(applyRuleToForm(start, [move], 'home').rows).toEqual([split('biz')])
  })

  /**
   * Inputs:   money already divided into two splits; a rule setting a category and payee
   * Expected: the splits are untouched, only the payee changes
   */
  it('leaves divided money as it is', () => {
    const rows = [split('home', 'a'), split('home', 'b')]
    const out = applyRuleToForm(
      form({ splitMode: true, rows }),
      [
        { type: 'set_category', categoryId: 'c1' },
        { type: 'set_payee', payee: 'Acme' },
      ],
      'home',
    )
    expect(out).toMatchObject({ payee: 'Acme', rows })
  })
})
