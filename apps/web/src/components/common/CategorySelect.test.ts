import type { CategoryView } from '@pond/shared'
import { describe, expect, it } from 'vitest'
import { VAutocomplete } from 'vuetify/components'
import { mountWithVuetify } from '../../testing/mountWithVuetify'
import CategorySelect from './CategorySelect.vue'

const category = (name: string, kind: CategoryView['kind']) =>
  ({ id: name, name, kind }) as CategoryView
const categories = [
  category('Paycheck', 'income'),
  category('Transfer', 'transfer'),
  category('Groceries', 'expense'),
  category('dining out', 'expense'),
]

const offered = (direction: 'in' | 'out' | undefined, modelValue: string | null = null) =>
  (
    mountWithVuetify(CategorySelect, { props: { categories, direction, modelValue } })
      .findComponent(VAutocomplete)
      .props('items') as { title: string }[]
  ).map((i) => i.title)

describe('CategorySelect (props: categories, direction, modelValue)', () => {
  /**
   * Inputs:   one income, one transfer and two expense categories, out of order; no direction
   * Expected: grouped under Money in, Money out and Transfer headings, A to Z within each
   *           whatever the capital letters
   */
  it('groups by kind and lists each group alphabetically', () => {
    expect(offered(undefined)).toEqual([
      'Money in',
      'Paycheck',
      'Money out',
      'dining out',
      'Groceries',
      'Transfer',
      'Transfer',
    ])
  })

  /**
   * Inputs:   the same list with direction "out", then "in"
   * Expected: money out leaves out income and needs no headings; money in offers everything,
   *           grouped (a refund is money in under an expense category)
   */
  it('offers only what fits the direction', () => {
    expect(offered('out')).toEqual(['dining out', 'Groceries', 'Transfer'])
    expect(offered('in')).toEqual(offered(undefined))
  })

  /**
   * Inputs:   money out on a transaction already saved as "Paycheck"
   * Expected: Paycheck is still listed, so the box shows its name and nothing changes by itself
   */
  it('keeps the category already chosen', () => {
    expect(offered('out', 'Paycheck')).toContain('Paycheck')
  })
})
