import type {
  AccountView,
  CreateAccountInput,
  MovedPart,
  SplitInputBody,
  TransactionQuery,
  TransferSearchResult,
  UpdateAccountInput,
  UpdateTransactionInput,
} from '@pond/shared'
import type {
  AccountRecord,
  BalanceSnapshotRecord,
  CategoryRecord,
  DismissedPair,
  NewSplit,
  Repos,
  SplitRecord,
  TransactionWithSplits,
} from '../repos/types.js'
import { SplitInvariantError } from '../repos/types.js'
import type { EventBus } from '../events.js'
import { distinct } from '../events.js'
import { seedsFor } from './categorySeeds.js'
import {
  checkTransferPair,
  matchTransfers,
  orientTransfer,
  pairKey,
  type TransferMatch,
} from './transfers.js'
import { viewTransaction, type TransactionView } from './visibility.js'

/**
 * Ledger business rules. Everything here talks to data only through `repos`, so it is tested on
 * in-memory fakes. Route handlers stay thin: they authorize the Space (createSpaceRouter),
 * validate input (zod), call one of these, and map LedgerError to an HTTP response.
 */

export class LedgerError extends Error {
  constructor(
    public status: number,
    public code: string,
    public extra: Record<string, unknown> = {},
  ) {
    super(code)
  }
}

export interface Actor {
  id: string
  isAdmin: boolean
}
export interface Deps {
  repos: Repos
  newId: () => string
  now: () => Date
  /** Optional: when present, core changes are announced to LilyPads. */
  events?: EventBus
}

/** The Spaces a transaction has splits in. */
export const spacesOf = (found: TransactionWithSplits | undefined): string[] =>
  distinct((found?.splits ?? []).map((sp) => sp.spaceId))

/** Announces a change to every Space the transaction touches (after the data is committed). */
export function announceTransaction(
  d: Deps,
  type: 'transaction.created' | 'transaction.updated' | 'split.changed',
  transactionId: string,
  extraSpaces: string[] = [],
): void {
  if (!d.events) return
  const spaces = distinct([
    ...spacesOf(d.repos.transactions.findById(transactionId)),
    ...extraSpaces,
  ])
  for (const spaceId of spaces) d.events.emit({ type, spaceId, transactionId })
}

const today = (d: Deps) => d.now().toISOString().slice(0, 10)
const notFound = () => new LedgerError(404, 'not_found')

export const isArchivedSpace = (repos: Repos, spaceId: string): boolean =>
  !!repos.spaces.findById(spaceId)?.archivedAt

export const hasArchivedSplit = (repos: Repos, splits: { spaceId: string }[]): boolean =>
  splits.some((s) => isArchivedSpace(repos, s.spaceId))

/** Changes that would alter an archived Space's books are refused until it is restored. */
function assertNoArchivedSplit(repos: Repos, splits: { spaceId: string }[]): void {
  if (hasArchivedSplit(repos, splits)) throw new LedgerError(409, 'space_archived')
}

/** Admins, owners and editors may change money data in a Space that isn't archived. */
export function canEditSpace(repos: Repos, actor: Actor, spaceId: string): boolean {
  if (isArchivedSpace(repos, spaceId)) return false
  if (actor.isAdmin) return true
  const role = repos.spaces.getRole(spaceId, actor.id)
  return role === 'owner' || role === 'editor'
}

/** Turns the repository's split-invariant error into a client-facing 400. */
function translate<T>(fn: () => T): T {
  try {
    return fn()
  } catch (e) {
    if (e instanceof SplitInvariantError) {
      throw new LedgerError(400, 'splits_do_not_balance', { problem: e.problem })
    }
    throw e
  }
}

// ---------- Accounts and balances ----------

export type { AccountView }

/** A bank's account would only come back at the next sync, and history is never deleted. */
const isDeletable = (repos: Repos, a: AccountRecord) =>
  a.connectionId === null && !repos.accounts.hasTransactions(a.id)

const accountView = (
  repos: Repos,
  a: AccountRecord,
  latest?: BalanceSnapshotRecord,
): AccountView => ({
  id: a.id,
  name: a.name,
  nickname: a.nickname,
  institutionName: a.institutionName,
  type: a.type,
  currency: a.currency,
  isManual: a.isManual,
  includeInNetWorth: a.includeInNetWorth,
  hidden: a.hidden,
  lastFour: a.lastFour,
  archived: a.archivedAt !== null,
  canDelete: isDeletable(repos, a),
  balanceCents: latest?.balanceCents ?? null,
  balanceDate: latest?.date ?? null,
})

function accountInSpace(repos: Repos, spaceId: string, accountId: string): AccountRecord {
  const a = repos.accounts.findById(accountId)
  if (!a || a.primarySpaceId !== spaceId) throw notFound()
  return a
}

export function listAccounts(d: Deps, spaceId: string, includeArchived = false): AccountView[] {
  const list = d.repos.accounts.listForSpace(spaceId, { includeArchived })
  const latest = new Map(
    d.repos.balances.latestForAccounts(list.map((a) => a.id)).map((b) => [b.accountId, b]),
  )
  return list.map((a) => accountView(d.repos, a, latest.get(a.id)))
}

export function getAccount(d: Deps, spaceId: string, accountId: string): AccountView {
  const a = accountInSpace(d.repos, spaceId, accountId)
  return accountView(d.repos, a, d.repos.balances.latestForAccounts([a.id])[0])
}

export function createAccount(d: Deps, spaceId: string, input: CreateAccountInput): AccountView {
  const space = d.repos.spaces.findById(spaceId)
  if (!space) throw notFound()
  const id = d.newId()
  d.repos.transaction(() => {
    d.repos.accounts.create({
      id,
      name: input.name,
      type: input.type,
      currency: input.currency ?? space.currency,
      nickname: input.nickname ?? null,
      institutionName: input.institutionName ?? null,
      lastFour: input.lastFour ?? null,
      includeInNetWorth: input.includeInNetWorth,
      primarySpaceId: spaceId,
      isManual: true,
    })
    if (input.openingBalanceCents !== undefined) {
      d.repos.balances.upsert({
        id: d.newId(),
        accountId: id,
        date: input.openingBalanceDate ?? today(d),
        balanceCents: input.openingBalanceCents,
        source: 'manual',
      })
    }
  })
  d.events?.emit({ type: 'account.added', spaceId, accountId: id })
  return getAccount(d, spaceId, id)
}

export function updateAccount(
  d: Deps,
  spaceId: string,
  accountId: string,
  input: UpdateAccountInput,
): AccountView {
  accountInSpace(d.repos, spaceId, accountId)
  const { archived, ...rest } = input
  d.repos.accounts.update(accountId, {
    ...rest,
    ...(archived === undefined ? {} : { archivedAt: archived ? d.now().toISOString() : null }),
  })
  return getAccount(d, spaceId, accountId)
}

/**
 * Deletes an account that was made by hand and never got a transaction. Balances recorded on it
 * stop counting, past months included. A rule naming it has to be changed first: dropping the
 * account from the rule could widen it to every account.
 */
export function deleteAccount(d: Deps, spaceId: string, accountId: string): void {
  d.repos.transaction(() => {
    const a = accountInSpace(d.repos, spaceId, accountId)
    if (a.connectionId !== null) throw new LedgerError(409, 'account_from_bank')
    if (d.repos.accounts.hasTransactions(a.id))
      throw new LedgerError(409, 'account_has_transactions')
    const named = d.repos.rules
      .listForSpace(spaceId)
      .some((r) => r.conditions.some((c) => c.type === 'account' && c.accountId === a.id))
    if (named) throw new LedgerError(409, 'account_used_by_rule')
    d.repos.accounts.softDelete(a.id, d.now().toISOString())
  })
}

/** Manual accounts have no bank feed, so balances are recorded by hand, one per day. */
export function setBalance(
  d: Deps,
  spaceId: string,
  accountId: string,
  date: string,
  input: { balanceCents: number; availableCents?: number | null },
): BalanceSnapshotRecord {
  accountInSpace(d.repos, spaceId, accountId)
  d.repos.balances.upsert({
    id: d.newId(),
    accountId,
    date,
    balanceCents: input.balanceCents,
    availableCents: input.availableCents ?? null,
    source: 'manual',
  })
  return d.repos.balances.listForAccount(accountId).find((b) => b.date === date)!
}

export function listBalances(d: Deps, spaceId: string, accountId: string): BalanceSnapshotRecord[] {
  accountInSpace(d.repos, spaceId, accountId)
  return d.repos.balances.listForAccount(accountId, { limit: 400 })
}

// ---------- Categories ----------

export function listCategories(
  d: Deps,
  spaceId: string,
  includeArchived = false,
): CategoryRecord[] {
  return d.repos.categories.listForSpace(spaceId, { includeArchived })
}

export function createCategory(
  d: Deps,
  spaceId: string,
  input: { name: string; kind: CategoryRecord['kind']; taxLine?: string; sortOrder?: number },
): CategoryRecord {
  const id = d.newId()
  d.repos.categories.create({ id, spaceId, ...input })
  return d.repos.categories.findById(id)!
}

export function updateCategory(
  d: Deps,
  spaceId: string,
  categoryId: string,
  input: {
    name?: string
    kind?: CategoryRecord['kind']
    taxLine?: string | null
    sortOrder?: number
    archived?: boolean
  },
): CategoryRecord {
  const c = d.repos.categories.findById(categoryId)
  if (!c || c.spaceId !== spaceId) throw notFound()
  const { archived, ...rest } = input
  d.repos.categories.update(categoryId, {
    ...rest,
    ...(archived === undefined ? {} : { archivedAt: archived ? d.now().toISOString() : null }),
  })
  return d.repos.categories.findById(categoryId)!
}

/** Gives a new Space its starter categories (Schedule C list for business Spaces). */
export function seedCategories(d: Deps, spaceId: string, type: 'personal' | 'business'): void {
  seedsFor(type).forEach((seed, i) => {
    d.repos.categories.create({
      id: d.newId(),
      spaceId,
      name: seed.name,
      kind: seed.kind,
      taxLine: seed.taxLine,
      sortOrder: i,
    })
  })
}

/** For Spaces that predate categories: seed any Space that has never had one. Idempotent. */
export function seedMissingCategories(d: Deps): number {
  let seeded = 0
  for (const space of d.repos.spaces.listAll()) {
    if (d.repos.categories.listForSpace(space.id, { includeArchived: true }).length === 0) {
      seedCategories(d, space.id, space.type)
      seeded++
    }
  }
  return seeded
}

// ---------- Transactions ----------

/**
 * Checks each split of a write and turns the request into rows. The actor must be able to edit
 * every Space a split lands in, and a category must belong to the split's own Space.
 * (The sum-to-amount rule is enforced by the repository itself.)
 */
function buildSplits(
  d: Deps,
  actor: Actor,
  input: SplitInputBody[],
  existing: SplitRecord[] = [],
): NewSplit[] {
  // A part that already sits in an archived Space may be sent back exactly as it was, so the rest
  // of the transaction can still be edited. Nothing else about it may change.
  const frozen = existing.filter((s) => isArchivedSpace(d.repos, s.spaceId))
  const built = input.map((s) => {
    if (!d.repos.spaces.findById(s.spaceId)) throw new LedgerError(400, 'unknown_space')
    if (isArchivedSpace(d.repos, s.spaceId)) {
      const i = frozen.findIndex(
        (f) =>
          f.spaceId === s.spaceId &&
          f.categoryId === (s.categoryId ?? null) &&
          f.amountCents === s.amountCents,
      )
      if (i < 0) throw new LedgerError(409, 'space_archived')
      const [kept] = frozen.splice(i, 1)
      return { ...kept!, id: d.newId() }
    }
    if (!canEditSpace(d.repos, actor, s.spaceId)) throw new LedgerError(403, 'forbidden_space')
    if (s.categoryId) {
      const c = d.repos.categories.findById(s.categoryId)
      if (!c || c.spaceId !== s.spaceId || c.archivedAt !== null) {
        throw new LedgerError(400, 'invalid_category')
      }
    }
    return {
      id: d.newId(),
      spaceId: s.spaceId,
      amountCents: s.amountCents,
      categoryId: s.categoryId ?? null,
      memo: s.memo ?? null,
      reimbursable: s.reimbursable ?? false,
    }
  })
  if (frozen.length > 0) throw new LedgerError(409, 'space_archived')
  return built
}

function viewOf(found: TransactionWithSplits, spaceId: string): TransactionView {
  const v = viewTransaction(found.txn, found.splits, found.account, spaceId)
  if (!v) throw notFound()
  return v
}

/** The transaction if `spaceId` can see it, and whether it is on one of that Space's accounts. */
function visibleTxn(d: Deps, spaceId: string, txnId: string) {
  const found = d.repos.transactions.findById(txnId)
  if (!found) throw notFound()
  const own = found.account.primarySpaceId === spaceId
  if (!own && !found.splits.some((s) => s.spaceId === spaceId)) throw notFound()
  return { found, own }
}

/** Editing needs the transaction to be on one of this Space's accounts. */
function editableTxn(d: Deps, spaceId: string, txnId: string): TransactionWithSplits {
  const { found, own } = visibleTxn(d, spaceId, txnId)
  if (!own) throw new LedgerError(403, 'forbidden')
  return found
}

export function createTransaction(
  d: Deps,
  actor: Actor,
  spaceId: string,
  input: {
    accountId: string
    date: string
    amountCents: number
    description: string
    payee?: string
    memo?: string
    pending?: boolean
    splits?: SplitInputBody[]
  },
): TransactionView {
  const account = accountInSpace(d.repos, spaceId, input.accountId)
  // Bank-fed accounts get their transactions from the bank; typing them too would duplicate them.
  if (!account.isManual) throw new LedgerError(409, 'synced_account')
  const splits = buildSplits(
    d,
    actor,
    input.splits ?? [{ spaceId, amountCents: input.amountCents }],
  )
  const id = d.newId()
  translate(() =>
    d.repos.transactions.create(
      {
        id,
        accountId: input.accountId,
        source: 'manual',
        date: input.date,
        amountCents: input.amountCents,
        descriptionRaw: input.description,
        payee: input.payee ?? null,
        memo: input.memo ?? null,
        pending: input.pending ?? false,
      },
      splits,
    ),
  )
  announceTransaction(d, 'transaction.created', id)
  return viewOf(d.repos.transactions.findById(id)!, spaceId)
}

export function updateTransaction(
  d: Deps,
  actor: Actor,
  spaceId: string,
  txnId: string,
  input: UpdateTransactionInput,
): TransactionView {
  const found = editableTxn(d, spaceId, txnId)
  const { splits: splitInput, description, ...rest } = input
  const amountChanges =
    input.amountCents !== undefined && input.amountCents !== found.txn.amountCents

  // The date and amount are part of what an archived Space recorded.
  if (amountChanges || (input.date !== undefined && input.date !== found.txn.date))
    assertNoArchivedSplit(d.repos, found.splits)

  if (amountChanges && d.repos.transfers.findByTransaction(txnId)) {
    throw new LedgerError(409, 'linked_transfer') // unlink first; the pair must stay equal and opposite
  }

  let splits: NewSplit[] | undefined
  if (splitInput) {
    splits = buildSplits(d, actor, splitInput, found.splits)
  } else if (amountChanges) {
    // One split covering the whole amount can follow the new total; more than one is ambiguous.
    if (found.splits.length !== 1) throw new LedgerError(400, 'splits_required')
    const only = found.splits[0]!
    splits = [{ ...only, id: d.newId(), amountCents: input.amountCents! }]
  }

  translate(() =>
    d.repos.transactions.update(
      txnId,
      {
        ...rest,
        userEdited: true,
        ...(description === undefined ? {} : { descriptionRaw: description }),
      },
      splits,
    ),
  )
  // Tell the Spaces that held a split before as well as those that hold one now.
  announceTransaction(d, 'transaction.updated', txnId, spacesOf(found))
  if (splits) announceTransaction(d, 'split.changed', txnId, spacesOf(found))
  return viewOf(d.repos.transactions.findById(txnId)!, spaceId)
}

/** Soft delete (data-model.md): the row stays for history. Only manual entries; bank-fed ones come from the bank. */
export function removeTransaction(d: Deps, spaceId: string, txnId: string): void {
  const found = editableTxn(d, spaceId, txnId)
  if (found.txn.source !== 'manual') throw new LedgerError(409, 'not_manual')
  assertNoArchivedSplit(d.repos, found.splits)
  const changed = d.repos.transaction(() => {
    const others = dropTransferLink(d, txnId)
    d.repos.transactions.update(txnId, { status: 'removed' })
    return others
  })
  announceTransaction(d, 'transaction.updated', txnId)
  announceRecategorized(d, changed)
}

export function getTransaction(d: Deps, spaceId: string, txnId: string, actor?: Actor) {
  const { found, own } = visibleTxn(d, spaceId, txnId)
  const link = own ? d.repos.transfers.findByTransaction(txnId) : undefined
  return {
    transaction: withMovedTo(d, actor, spaceId, viewOf(found, spaceId)),
    transfer: link
      ? {
          id: link.id,
          fromTransactionId: link.fromTransactionId,
          toTransactionId: link.toTransactionId,
        }
      : null,
  }
}

/**
 * Says where a transaction's other parts went, on the account's own Space only. Names are for
 * people in that Space and admins (who are owners everywhere); others learn only that it moved.
 */
function withMovedTo(
  d: Deps,
  actor: Actor | undefined,
  spaceId: string,
  view: TransactionView,
): TransactionView {
  // Without a person (a LilyPad asking), there is nobody to name a Space to.
  if (!actor || view.kind !== 'full') return view
  const elsewhere = view.splits.filter((s) => s.spaceId !== spaceId)
  if (elsewhere.length === 0) return view
  const movedTo = elsewhere.map((s): MovedPart => {
    const sp = d.repos.spaces.findById(s.spaceId)
    const allowed = actor.isAdmin || !!d.repos.spaces.getRole(s.spaceId, actor.id)
    if (!sp || !allowed) {
      return {
        spaceId: null,
        spaceName: null,
        categoryName: null,
        amountCents: s.amountCents,
        canOpen: false,
      }
    }
    return {
      spaceId: sp.id,
      spaceName: sp.name,
      categoryName: s.categoryId ? (d.repos.categories.findById(s.categoryId)?.name ?? null) : null,
      amountCents: s.amountCents,
      canOpen: !sp.archivedAt,
    }
  })
  return { ...view, movedTo }
}

export function listTransactions(d: Deps, spaceId: string, q: TransactionQuery, actor?: Actor) {
  const { limit, offset, ...filters } = q
  const { rows, total } = d.repos.transactions.listForSpace(spaceId, filters, { limit, offset })
  const transactions = rows.flatMap((r) => {
    const v = viewTransaction(r.txn, r.splits, r.account, spaceId)
    return v ? [withMovedTo(d, actor, spaceId, v)] : []
  })
  return { transactions, total, limit, offset }
}

// ---------- Transfers ----------

/**
 * Sets or clears the Transfer category on the sides of a transfer. Only a plain one-split
 * transaction is touched (parts a person divided up are left as they are), and only in a Space
 * `mayChange` allows. Returns the ids that changed, for the caller to announce.
 */
export function setTransferCategory(
  d: Deps,
  txnIds: string[],
  linked: boolean,
  mayChange: (spaceId: string) => boolean,
): string[] {
  const changed: string[] = []
  for (const id of txnIds) {
    const splits = d.repos.transactions.findById(id)?.splits
    if (splits?.length !== 1) continue
    const { spaceId, categoryId, amountCents, memo, reimbursable } = splits[0]!
    if (!mayChange(spaceId)) continue
    const current = categoryId ? d.repos.categories.findById(categoryId) : undefined
    // Linking: nothing to do if it already is a transfer. Unlinking: only undo a transfer one.
    if ((current?.kind === 'transfer') === linked) continue
    const next = linked
      ? d.repos.categories.listForSpace(spaceId).find((c) => c.kind === 'transfer')?.id
      : null
    if (next === undefined) continue // the Space has no Transfer category to give it
    d.repos.transactions.update(id, {}, [
      { id: d.newId(), spaceId, categoryId: next, amountCents, memo, reimbursable },
    ])
    changed.push(id)
  }
  return changed
}

export const announceRecategorized = (d: Deps, txnIds: string[]) => {
  for (const id of txnIds) {
    announceTransaction(d, 'transaction.updated', id)
    announceTransaction(d, 'split.changed', id)
  }
}

/**
 * Both sides of a pair the actor names, one of them in `spaceId`. A transaction that isn't
 * found, or is on an account the actor can't edit, is "not found" so nothing leaks.
 */
function editablePair(d: Deps, actor: Actor, spaceId: string, aId: string, bId: string) {
  const load = (id: string) => {
    const found = d.repos.transactions.findById(id)
    const acctSpace = found?.account.primarySpaceId
    if (!found || !acctSpace || !canEditSpace(d.repos, actor, acctSpace)) throw notFound()
    return found
  }
  const a = load(aId)
  const b = load(bId)
  // Linking takes both transactions out of every Space's income and spending.
  for (const side of [a, b]) assertNoArchivedSplit(d.repos, side.splits)
  if (a.account.primarySpaceId !== spaceId && b.account.primarySpaceId !== spaceId) throw notFound()
  const problem = checkTransferPair(a, b)
  if (problem) throw new LedgerError(400, 'cannot_link', { problem })
  if (d.repos.transfers.findByTransaction(aId) || d.repos.transfers.findByTransaction(bId)) {
    throw new LedgerError(409, 'already_linked')
  }
  return orientTransfer(a, b)
}

/** Links a money-out transaction and a money-in transaction on different accounts as one transfer. */
export function linkTransfer(d: Deps, actor: Actor, spaceId: string, aId: string, bId: string) {
  const { from, to } = editablePair(d, actor, spaceId, aId, bId)
  const id = d.newId()
  const changed = d.repos.transaction(() => {
    d.repos.transfers.create({
      id,
      fromTransactionId: from.txn.id,
      toTransactionId: to.txn.id,
      createdBy: 'user',
    })
    d.repos.transfers.undismiss(from.txn.id, to.txn.id)
    return setTransferCategory(d, [aId, bId], true, (sp) => canEditSpace(d.repos, actor, sp))
  })
  announceRecategorized(d, changed)
  return { id, fromTransactionId: from.txn.id, toTransactionId: to.txn.id }
}

export function unlinkTransfer(d: Deps, actor: Actor, spaceId: string, txnId: string): void {
  editableTxn(d, spaceId, txnId)
  const link = d.repos.transfers.findByTransaction(txnId)
  if (!link) throw notFound()
  for (const id of [link.fromTransactionId, link.toTransactionId])
    assertNoArchivedSplit(d.repos, d.repos.transactions.findById(id)?.splits ?? [])
  // Unlinking changes the other side too, so the actor must be able to edit both accounts.
  for (const id of [link.fromTransactionId, link.toTransactionId]) {
    const side = d.repos.transactions.findById(id)
    const sp = side?.account.primarySpaceId
    if (!sp || !canEditSpace(d.repos, actor, sp)) throw new LedgerError(403, 'forbidden')
  }
  const changed = d.repos.transaction(() => {
    d.repos.transfers.delete(link.id)
    d.repos.transfers.dismiss(link.fromTransactionId, link.toTransactionId)
    return setTransferCategory(d, [link.fromTransactionId, link.toTransactionId], false, (sp) =>
      canEditSpace(d.repos, actor, sp),
    )
  })
  announceRecategorized(d, changed)
}

/**
 * For a transaction that is going away (deleted, or gone from the bank): drops its transfer
 * link, and the other side stops being a transfer. Returns the ids that changed.
 */
export function dropTransferLink(d: Deps, goneId: string): string[] {
  const link = d.repos.transfers.findByTransaction(goneId)
  if (!link) return []
  d.repos.transfers.delete(link.id)
  const other = link.fromTransactionId === goneId ? link.toTransactionId : link.fromTransactionId
  return setTransferCategory(d, [other], false, (sp) => !isArchivedSpace(d.repos, sp))
}

// ---------- Finding transfers ----------

type Unlinked = Pick<TransactionWithSplits, 'txn' | 'account'>

const dismissedKeys = (pairs: DismissedPair[]) =>
  new Set(pairs.map((p) => pairKey(p.fromTransactionId, p.toTransactionId)))

/**
 * May a sure match be linked without asking? Both accounts must be in the same Space, and each
 * side must be untouched in that Space: one split, with no category or a Transfer one. Anything
 * a person categorized or divided is theirs to decide.
 */
function safeToLink(d: Deps, { from, to }: TransferMatch<Unlinked>): boolean {
  const spaceId = from.account.primarySpaceId
  if (!spaceId || to.account.primarySpaceId !== spaceId) return false
  return [from, to].every(({ txn }) => {
    const splits = d.repos.transactions.findById(txn.id)!.splits
    if (splits.length !== 1 || splits[0]!.spaceId !== spaceId) return false
    const { categoryId } = splits[0]!
    return !categoryId || d.repos.categories.findById(categoryId)?.kind === 'transfer'
  })
}

/** Links the sure pairs among `matches` and returns the rest. */
function linkSure(d: Deps, matches: TransferMatch<Unlinked>[]) {
  const linked: string[] = []
  const rest: TransferMatch<Unlinked>[] = []
  const changed: string[] = []
  d.repos.transaction(() => {
    for (const match of matches) {
      if (!match.sure || !safeToLink(d, match)) {
        rest.push(match)
        continue
      }
      const ids = [match.from.txn.id, match.to.txn.id]
      d.repos.transfers.create({
        id: d.newId(),
        fromTransactionId: ids[0]!,
        toTransactionId: ids[1]!,
        createdBy: 'auto',
      })
      changed.push(...setTransferCategory(d, ids, true, () => true))
      linked.push(...ids)
    }
  })
  // Pads see "linked transfer" on a transaction, so every linked side has changed.
  for (const id of linked) announceTransaction(d, 'transaction.updated', id)
  for (const id of changed) announceTransaction(d, 'split.changed', id)
  return { count: linked.length / 2, rest }
}

/**
 * The automatic run after a bank sync or CSV import. It stays inside one Space, so it can never
 * show one Space anything about another. Returns how many transfers it linked.
 */
export function autoLinkTransfers(d: Deps, spaceId: string): number {
  if (isArchivedSpace(d.repos, spaceId)) return 0
  const matches = matchTransfers(
    d.repos.transactions.listUnlinked([spaceId]),
    dismissedKeys(d.repos.transfers.listDismissed()),
  )
  return linkSure(d, matches).count
}

const SUGGESTION_LIMIT = 50

const suggestionSide = ({ txn, account }: Unlinked) => ({
  id: txn.id,
  date: txn.date,
  accountName: account.name,
  description: txn.descriptionRaw,
  amountCents: txn.amountCents,
  currency: account.currency,
})

/**
 * "Find transfers": links the sure pairs and lists the others for the person to decide. It also
 * looks in the other Spaces the actor can edit, but only pairs with one side in `spaceId`.
 */
export function findTransfers(d: Deps, actor: Actor, spaceId: string): TransferSearchResult {
  const editable = d.repos.spaces
    .listAll()
    .map((s) => s.id)
    .filter((id) => canEditSpace(d.repos, actor, id))
  const matches = matchTransfers(
    d.repos.transactions.listUnlinked(editable),
    dismissedKeys(d.repos.transfers.listDismissed()),
  ).filter((m) => [m.from, m.to].some((side) => side.account.primarySpaceId === spaceId))
  const { count, rest } = linkSure(d, matches)
  // Newest first, leaving out any that couldn't be linked anyway.
  const open = rest
    .filter((m) =>
      [m.from, m.to].every(
        (side) => !hasArchivedSplit(d.repos, d.repos.transactions.findById(side.txn.id)!.splits),
      ),
    )
    .reverse()
  return {
    linked: count,
    total: open.length,
    suggestions: open
      .slice(0, SUGGESTION_LIMIT)
      .map((m) => ({ from: suggestionSide(m.from), to: suggestionSide(m.to) })),
  }
}

/** "Not a transfer": stop offering this pair. */
export function dismissTransfer(
  d: Deps,
  actor: Actor,
  spaceId: string,
  aId: string,
  bId: string,
): void {
  const { from, to } = editablePair(d, actor, spaceId, aId, bId)
  d.repos.transfers.dismiss(from.txn.id, to.txn.id)
}
