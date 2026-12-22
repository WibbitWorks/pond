import type { RuleAction, RuleCondition } from '@pond/shared'

/** What the rule form starts with when a rule is made from a transaction. */
export interface RuleDraft {
  name: string
  conditions: RuleCondition[]
  actions: RuleAction[]
}

/**
 * Bank text often ends in a store or reference number that differs every time, so those last
 * words are left off. Only from the end, and never down to fewer than three letters: a shorter
 * text would match far too much.
 */
export function matchText(text: string): string {
  const words = text.trim().split(/\s+/)
  let end = words.length
  while (end > 1 && /\d|^[#*-]+$/.test(words[end - 1]!)) end--
  const trimmed = words.slice(0, end).join(' ')
  return (/\p{L}{3}/u.test(trimmed) ? trimmed : words.join(' ')).slice(0, 200)
}

export function ruleDraft(from: {
  description: string
  payee: string
  /** The category chosen on the transaction, if it has just one. */
  categoryId: string | null
  /** The other Space the transaction's money was put in, if it was. */
  spaceId: string | null
}): RuleDraft {
  const field = from.payee.trim() ? 'payee' : 'description'
  const value = matchText(field === 'payee' ? from.payee : from.description)
  return {
    name: value.slice(0, 80),
    conditions: [{ type: 'text', field, op: 'contains', value }],
    actions: [
      ...(from.spaceId ? [{ type: 'move_to_space' as const, spaceId: from.spaceId }] : []),
      ...(from.categoryId ? [{ type: 'set_category' as const, categoryId: from.categoryId }] : []),
    ],
  }
}
