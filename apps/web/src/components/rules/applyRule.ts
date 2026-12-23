import type { RuleAction } from '@pond/shared'

export interface FormSplit {
  spaceId: string
  categoryId: string | null
  cents: number | null
  memo: string
  reimbursable: boolean
}

/** The parts of the transaction form a rule can change. */
export interface RuleTarget {
  payee: string
  cents: number | null
  splitMode: boolean
  simpleCategory: string | null
  simpleReimbursable: boolean
  rows: FormSplit[]
}

/**
 * What a rule does, applied to the transaction form so that Save keeps it. Money a person has
 * divided into several splits is left as it is. Linking a transfer isn't part of the form.
 */
export function applyRuleToForm(
  form: RuleTarget,
  actions: RuleAction[],
  activeSpaceId: string,
): RuleTarget {
  const next = { ...form }
  let categoryId: string | undefined
  let moveTo: string | undefined
  let reimbursable = false
  for (const a of actions) {
    if (a.type === 'set_payee') next.payee = a.payee
    else if (a.type === 'set_category') categoryId = a.categoryId
    else if (a.type === 'move_to_space') moveTo = a.spaceId
    else if (a.type === 'mark_reimbursable') reimbursable = true
  }
  if (form.splitMode && form.rows.length > 1) return next
  if (!categoryId && !moveTo && !reimbursable) return next

  const now: FormSplit = form.splitMode
    ? form.rows[0]!
    : {
        spaceId: activeSpaceId,
        categoryId: form.simpleCategory,
        cents: form.cents,
        memo: '',
        reimbursable: form.simpleReimbursable,
      }
  // A category belongs to the Space the rule was written for, unless the rule moves the money.
  const spaceId = moveTo ?? (categoryId ? activeSpaceId : now.spaceId)
  const split: FormSplit = {
    ...now,
    spaceId,
    categoryId: categoryId ?? (spaceId === now.spaceId ? now.categoryId : null),
    reimbursable: reimbursable || now.reimbursable,
  }
  if (spaceId === activeSpaceId && !split.memo) {
    next.splitMode = false
    next.rows = []
    next.simpleCategory = split.categoryId
    next.simpleReimbursable = split.reimbursable
  } else {
    next.splitMode = true
    next.rows = [split]
  }
  return next
}
