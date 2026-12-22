import type { AccountRecord, TransactionRecord } from '../repos/types.js'

export type TransferProblem =
  'same_transaction' | 'same_account' | 'not_active' | 'not_opposite' | 'currency_mismatch'

interface Side {
  txn: TransactionRecord
  account: Pick<AccountRecord, 'id' | 'currency'>
}

/**
 * Can these two transactions be linked as one transfer? A transfer is money leaving one
 * account (negative) and arriving in another (positive) for the same amount and currency
 * (v1 does no currency conversion). Returns the reason it can't, or null.
 */
export function checkTransferPair(a: Side, b: Side): TransferProblem | null {
  if (a.txn.id === b.txn.id) return 'same_transaction'
  if (a.account.id === b.account.id) return 'same_account'
  if (a.txn.status !== 'active' || b.txn.status !== 'active') return 'not_active'
  if (a.account.currency !== b.account.currency) return 'currency_mismatch'
  if (a.txn.amountCents === 0 || a.txn.amountCents !== -b.txn.amountCents) return 'not_opposite'
  return null
}

/** Orders a pair as { from: the negative side (money out), to: the positive side }. */
export function orientTransfer<T extends { txn: TransactionRecord }>(
  a: T,
  b: T,
): { from: T; to: T } {
  return a.txn.amountCents < 0 ? { from: a, to: b } : { from: b, to: a }
}

/** How many days apart the two sides of a transfer may be. */
export const TRANSFER_WINDOW_DAYS = 5

export interface MatchSide extends Side {
  txn: TransactionRecord
}

export interface TransferMatch<T> {
  from: T
  to: T
  /** Safe to link without asking: the only match for both sides, and it reads like a transfer. */
  sure: boolean
}

export const pairKey = (fromId: string, toId: string): string => `${fromId}|${toId}`

const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / 86_400_000
const saysTransfer = ({ txn }: MatchSide) =>
  /transfer/i.test(`${txn.descriptionRaw} ${txn.payee ?? ''}`)

/**
 * Every pair among `items` that could be one transfer, leaving out dismissed pairs. A pending
 * transaction counts when judging whether a match is the only one, but is never in a result:
 * the bank replaces it when it posts.
 */
export function matchTransfers<T extends MatchSide>(
  items: T[],
  dismissed: ReadonlySet<string>,
): TransferMatch<T>[] {
  const incoming = new Map<string, T[]>()
  for (const item of items) {
    if (item.txn.amountCents <= 0) continue
    const key = `${item.account.currency}|${item.txn.amountCents}`
    const list = incoming.get(key)
    if (list) list.push(item)
    else incoming.set(key, [item])
  }
  const pairs: { from: T; to: T }[] = []
  const count = new Map<string, number>()
  for (const from of items) {
    if (from.txn.amountCents >= 0) continue
    const day = dayNumber(from.txn.date)
    for (const to of incoming.get(`${from.account.currency}|${-from.txn.amountCents}`) ?? []) {
      if (Math.abs(dayNumber(to.txn.date) - day) > TRANSFER_WINDOW_DAYS) continue
      if (dismissed.has(pairKey(from.txn.id, to.txn.id))) continue
      if (checkTransferPair(from, to)) continue
      pairs.push({ from, to })
      for (const id of [from.txn.id, to.txn.id]) count.set(id, (count.get(id) ?? 0) + 1)
    }
  }
  return pairs
    .filter(({ from, to }) => !from.txn.pending && !to.txn.pending)
    .map(({ from, to }) => ({
      from,
      to,
      sure:
        count.get(from.txn.id) === 1 &&
        count.get(to.txn.id) === 1 &&
        (saysTransfer(from) || saysTransfer(to)),
    }))
}
