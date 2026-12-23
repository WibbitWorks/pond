import type { MovedPart, TransactionView } from '@pond/shared'

export const movedParts = (t: TransactionView | null): MovedPart[] =>
  (t?.kind === 'full' && t.movedTo) || []

/** "Business · Software", or "another Space" for someone who isn't in it. */
export const destination = (p: MovedPart): string =>
  p.spaceName ? [p.spaceName, p.categoryName].filter(Boolean).join(' · ') : 'another Space'
