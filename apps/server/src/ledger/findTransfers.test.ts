import { describe, expect, it } from 'vitest'
import { IDS, makeLedgerWorld, type LedgerWorld } from '../testing/ledgerWorld'
import {
  LedgerError,
  autoLinkTransfers,
  createTransaction,
  dismissTransfer,
  findTransfers,
  linkTransfer,
  unlinkTransfer,
} from './service'

/**
 * Finding transfers. Mock data comes from makeLedgerWorld(): CHECKING and SAVINGS in HOME, CARD
 * in BIZ; ann edits HOME only, dee edits both. Fake repositories, no database.
 */

const txn = (
  w: LedgerWorld,
  accountId: string,
  amountCents: number,
  over: { date?: string; description?: string; pending?: boolean; categoryId?: string } = {},
) => {
  const space = accountId === IDS.CARD ? IDS.BIZ : IDS.HOME
  return createTransaction(w.deps, w.actors.dee, space, {
    accountId,
    date: over.date ?? '2030-01-10',
    amountCents,
    description: over.description ?? 'Online Transfer',
    pending: over.pending,
    splits: over.categoryId
      ? [{ spaceId: space, amountCents, categoryId: over.categoryId }]
      : undefined,
  }).id
}
const link = (w: LedgerWorld, id: string) => w.repos.transfers.findByTransaction(id)

describe('autoLinkTransfers(deps, spaceId)', () => {
  /**
   * Inputs:   -5000 on CHECKING "Online Transfer" and +5000 on SAVINGS three days later
   * Expected: one link, createdBy "auto", both sides in the Transfer category
   */
  it('links the only match when it reads like a transfer', () => {
    const w = makeLedgerWorld()
    const out = txn(w, IDS.CHECKING, -5000)
    const inn = txn(w, IDS.SAVINGS, 5000, { date: '2030-01-13', description: 'Deposit' })
    expect(autoLinkTransfers(w.deps, IDS.HOME)).toBe(1)
    expect(link(w, out)).toMatchObject({ toTransactionId: inn, createdBy: 'auto' })
    for (const id of [out, inn])
      expect(w.repos.transactions.findById(id)!.splits[0]!.categoryId).toBe(
        w.category('HOME', 'Transfer'),
      )
  })

  /**
   * Inputs:   separate pairs that are each doubtful: no "transfer" in either description; six
   *           days apart; a side a person categorized; a pending side; two possible partners
   * Expected: nothing is linked
   */
  it('leaves every doubtful pair alone', () => {
    const w = makeLedgerWorld()
    txn(w, IDS.CHECKING, -100, { description: 'Store' })
    txn(w, IDS.SAVINGS, 100, { description: 'Refund' })
    txn(w, IDS.CHECKING, -200)
    txn(w, IDS.SAVINGS, 200, { date: '2030-01-16' })
    txn(w, IDS.CHECKING, -300, { categoryId: w.category('HOME', 'Groceries') })
    txn(w, IDS.SAVINGS, 300)
    txn(w, IDS.CHECKING, -400, { pending: true })
    txn(w, IDS.SAVINGS, 400)
    txn(w, IDS.CHECKING, -500)
    txn(w, IDS.SAVINGS, 500)
    txn(w, IDS.SAVINGS, 500)
    expect(autoLinkTransfers(w.deps, IDS.HOME)).toBe(0)
  })

  /**
   * Inputs:   -5000 in HOME and +5000 in BIZ, both saying "Transfer"
   * Expected: not linked from either Space: the automatic run never crosses Spaces
   */
  it('never links across Spaces by itself', () => {
    const w = makeLedgerWorld()
    const out = txn(w, IDS.CHECKING, -5000)
    txn(w, IDS.CARD, 5000)
    expect(autoLinkTransfers(w.deps, IDS.HOME) + autoLinkTransfers(w.deps, IDS.BIZ)).toBe(0)
    expect(link(w, out)).toBeUndefined()
  })

  /**
   * Inputs:   a pair linked, then unlinked by a person, then the run again
   * Expected: not linked again; linking it by hand still works and lifts the block
   */
  it('remembers a pair a person unlinked', () => {
    const w = makeLedgerWorld()
    const out = txn(w, IDS.CHECKING, -5000)
    const inn = txn(w, IDS.SAVINGS, 5000)
    autoLinkTransfers(w.deps, IDS.HOME)
    unlinkTransfer(w.deps, w.actors.ann, IDS.HOME, out)
    expect(autoLinkTransfers(w.deps, IDS.HOME)).toBe(0)
    linkTransfer(w.deps, w.actors.ann, IDS.HOME, out, inn)
    expect(w.repos.transfers.listDismissed()).toEqual([])
  })
})

describe('findTransfers(deps, actor, spaceId) / dismissTransfer(deps, actor, spaceId, aId, bId)', () => {
  /**
   * Inputs:   one sure pair, and one pair with no "transfer" wording
   * Expected: the sure one is linked (linked: 1); the other is listed, money-out as "from";
   *           after "Not a transfer" it is no longer listed
   */
  it('links the clear pairs and lists the rest until turned down', () => {
    const w = makeLedgerWorld()
    txn(w, IDS.CHECKING, -5000)
    txn(w, IDS.SAVINGS, 5000)
    const out = txn(w, IDS.CHECKING, -900, { description: 'Card payment' })
    const inn = txn(w, IDS.SAVINGS, 900, { description: 'Thank you' })
    const first = findTransfers(w.deps, w.actors.ann, IDS.HOME)
    expect(first).toMatchObject({ linked: 1, total: 1 })
    expect(first.suggestions[0]).toMatchObject({ from: { id: out }, to: { id: inn } })
    dismissTransfer(w.deps, w.actors.ann, IDS.HOME, inn, out)
    expect(findTransfers(w.deps, w.actors.ann, IDS.HOME)).toMatchObject({ linked: 0, total: 0 })
  })

  /**
   * Inputs:   -5000 in HOME and +5000 in BIZ; searched by ann (HOME only), then dee (both)
   * Expected: ann sees nothing about BIZ; dee gets it listed, not linked, since it crosses Spaces
   */
  it('lists a cross-Space pair only to someone who can edit both, and never links it', () => {
    const w = makeLedgerWorld()
    const out = txn(w, IDS.CHECKING, -5000)
    const inn = txn(w, IDS.CARD, 5000)
    expect(findTransfers(w.deps, w.actors.ann, IDS.HOME)).toMatchObject({ total: 0 })
    expect(findTransfers(w.deps, w.actors.dee, IDS.HOME)).toMatchObject({ linked: 0, total: 1 })
    expect(link(w, out)).toBeUndefined()
    let code = ''
    try {
      dismissTransfer(w.deps, w.actors.ann, IDS.HOME, out, inn)
    } catch (e) {
      code = (e as LedgerError).code
    }
    expect(code).toBe('not_found')
  })
})
