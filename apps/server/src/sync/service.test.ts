import { describe, expect, it } from 'vitest'
import {
  LedgerError,
  createTransaction,
  updateTransaction,
  linkTransfer,
  seedCategories,
} from '../ledger/service'
import { createRule } from '../rules/service'
import { SimpleFinError } from '../simplefin/types'
import { buildAccount } from '../testing/factories'
import { noon, sfAccount, sfTxn } from '../testing/fakeSimpleFin'
import { SPACE, TOKEN, makeSyncWorld } from '../testing/syncWorld'
import {
  MANUAL_REQUEST_LIMIT,
  SCHEDULED_REQUEST_LIMIT,
  checkRequestBudget,
  recordRequest,
} from './budget'
import {
  FIRST_SYNC_DAYS,
  SLICE_DAYS,
  MANUAL_SYNC_MIN_SECONDS,
  OVERLAP_DAYS,
  assignAccount,
  connectSimpleFin,
  mergeSlices,
  sliceWindow,
  discoverAccounts,
  guessAccountType,
  listConnections,
  matchAccount,
  disconnectConnection,
  syncAll,
  syncConnection,
} from './service'

/**
 * SimpleFIN sync tests. Mock data comes from makeSyncWorld(): an admin, Spaces HOME and BIZ, a
 * scripted FakeSimpleFin "bank", a fixed clock (2030-01-15 12:00 UTC) and UTC time. Everything
 * runs on in-memory fakes: no database, no network.
 */

const DAY = 86_400_000
const codeOf = async (p: Promise<unknown> | (() => unknown)) => {
  try {
    await (typeof p === 'function' ? p() : p)
  } catch (e) {
    return e instanceof LedgerError ? e.code : `other:${(e as Error).message}`
  }
  return 'no error'
}
const checking = (txs = [sfTxn({ id: 'T1' })]) =>
  sfAccount({ id: 'ACT-1', name: 'Everyday Checking', transactions: txs })

describe('connectSimpleFin (step 1: Setup Token to Access URL)', () => {
  /**
   * Function: connectSimpleFin(deps, actor, { setupToken, label })
   * Inputs:   a valid token; the bank reports checking and savings accounts
   * Expected: the token is claimed once; the connection is active; the Access URL is stored
   *           ENCRYPTED (it never appears in plain text in the repository); both accounts exist
   *           unassigned, hidden and with syncing off, with guessed types
   */
  it('claims the token, stores the Access URL encrypted, and discovers accounts unassigned', async () => {
    const w = makeSyncWorld()
    w.bank.returns([checking([]), sfAccount({ id: 'ACT-2', name: 'High Yield Savings' })])
    const { connection, discovery } = await connectSimpleFin(w.deps, w.admin, {
      setupToken: TOKEN,
      label: 'My bank',
    })
    expect(w.bank.claims).toEqual([TOKEN])
    expect(connection).toMatchObject({ label: 'My bank', status: 'active', lastSyncedAt: null })
    const stored = w.repos.connections.findById(connection.id)!
    expect(stored.accessUrlEnc).toMatch(/^v1:/)
    expect(stored.accessUrlEnc).not.toContain('secret-pass')
    expect(discovery).toMatchObject({ found: 2, added: 2 })
    expect(connection.accounts).toHaveLength(2)
    for (const a of connection.accounts)
      expect(a).toMatchObject({ primarySpaceId: null, hidden: true, syncEnabled: false })
    expect(connection.accounts.map((a) => a.type).sort()).toEqual(['checking', 'savings'])
    expect(w.repos.accounts.findByExternal(connection.id, 'ACT-1')).toMatchObject({
      isManual: false,
      institutionName: 'Test Bank',
    })
  })

  /**
   * Function: connectSimpleFin(...) (secrets stay out of responses and logs)
   * Inputs:   a successful connect
   * Expected: the audit log records "connection.created" with the label, and neither the view
   *           returned to the caller nor any audit entry contains the Access URL or its password
   */
  it('never exposes the Access URL in the response or the audit log', async () => {
    const w = makeSyncWorld()
    w.bank.returns([checking([])])
    const r = await connectSimpleFin(w.deps, w.admin, { setupToken: TOKEN, label: 'My bank' })
    const audit = w.repos.audit.list({ limit: 50 })
    expect(audit.map((a) => a.action)).toContain('connection.created')
    for (const text of [JSON.stringify(r), JSON.stringify(audit)]) {
      expect(text).not.toContain('secret-pass')
      expect(text).not.toContain('bridge.simplefin.test')
      expect(text).not.toContain(TOKEN)
    }
  })

  /**
   * Function: connectSimpleFin(...) (bad token)
   * Inputs:   the bank rejects the claim (403 "token_rejected"); and an unsafe URL error
   * Expected: LedgerError "token_rejected" (400) and "unsafe_url" (400); nothing is stored
   */
  it('stores nothing when the token is rejected', async () => {
    const w = makeSyncWorld()
    w.bank.rejectClaim(new SimpleFinError('token_rejected', 'nope'))
    expect(await codeOf(connectSimpleFin(w.deps, w.admin, { setupToken: TOKEN, label: 'x' }))).toBe(
      'token_rejected',
    )
    w.bank.rejectClaim(new SimpleFinError('unsafe_url', 'private'))
    expect(await codeOf(connectSimpleFin(w.deps, w.admin, { setupToken: TOKEN, label: 'x' }))).toBe(
      'unsafe_url',
    )
    expect(w.repos.connections.list()).toEqual([])
  })

  /**
   * Function: connectSimpleFin(...) (token is single-use)
   * Inputs:   the claim works but listing accounts then fails (network)
   * Expected: the connection is STILL saved (the Access URL must not be lost), active, with the
   *           failure shown in lastError and no discovery result
   */
  it('keeps the connection when discovery fails after a successful claim', async () => {
    const w = makeSyncWorld()
    w.bank.fail(new SimpleFinError('network', 'Could not reach SimpleFIN.'))
    const r = await connectSimpleFin(w.deps, w.admin, { setupToken: TOKEN, label: 'My bank' })
    expect(r.discovery).toBeNull()
    expect(r.connection).toMatchObject({
      status: 'active',
      lastError: 'Could not reach SimpleFIN.',
    })
    expect(w.repos.connections.list()).toHaveLength(1)
  })
})

describe('discoverAccounts and assignAccount (step 2: account discovery and Space assignment)', () => {
  /**
   * Function: discoverAccounts(deps, connectionId)
   * Inputs:   a connection with one known account; the bank now reports it plus a new one and one
   *           in an unsupported (URL) currency
   * Expected: only the new supported account is added (added = 1); the known one is untouched; a
   *           warning names the unsupported one
   */
  it('adds only accounts it has not seen, skipping unsupported currencies', async () => {
    const w = makeSyncWorld()
    const id = await w.connect([checking([])])
    w.bank.returns([
      checking([]),
      sfAccount({ id: 'ACT-2', name: 'Savings' }),
      sfAccount({ id: 'ACT-3', name: 'Weird', currency: null }),
    ])
    const r = await discoverAccounts(w.deps, id)
    expect(r.added).toBe(1)
    expect(r.warnings.join(' ')).toContain('unsupported currency')
    expect(w.repos.accounts.listForConnection(id)).toHaveLength(2)
  })

  /**
   * Function: assignAccount(deps, actor, connectionId, accountId, { primarySpaceId })
   * Inputs:   an unassigned bank account assigned to HOME, then unassigned again (no history yet)
   * Expected: assigned: in HOME, visible, syncing on, audited with the Space; unassigned: no
   *           Space, hidden, syncing off
   */
  it('assigning a Space turns syncing on, and unassigning turns it off', async () => {
    const w = makeSyncWorld()
    const id = await w.connect([checking([])])
    const accountId = w.assign(id, 'ACT-1', 'HOME')
    expect(w.repos.accounts.findById(accountId)).toMatchObject({
      primarySpaceId: SPACE.HOME,
      hidden: false,
      syncEnabled: true,
    })
    expect(
      w.repos.audit.list({ limit: 20 }).find((a) => a.action === 'connection.account_assigned')
        ?.meta,
    ).toMatchObject({ spaceId: SPACE.HOME })
    assignAccount(w.deps, w.admin, id, accountId, { primarySpaceId: null })
    expect(w.repos.accounts.findById(accountId)).toMatchObject({
      primarySpaceId: null,
      hidden: true,
      syncEnabled: false,
    })
  })

  /**
   * Function: assignAccount(...) (validation)
   * Inputs:   an unknown Space; an account from another connection; and moving an account that
   *           already has transactions
   * Expected: "unknown_space" (400); "not_found" (404); "has_transactions" (409)
   */
  it('rejects unknown Spaces, foreign accounts, and moving an account with history', async () => {
    const w = makeSyncWorld()
    const id = await w.connect([checking()])
    const accountId = w.repos.accounts.findByExternal(id, 'ACT-1')!.id
    expect(
      await codeOf(() => assignAccount(w.deps, w.admin, id, accountId, { primarySpaceId: 'nope' })),
    ).toBe('unknown_space')
    expect(
      await codeOf(() =>
        assignAccount(w.deps, w.admin, id, 'ghost', { primarySpaceId: SPACE.HOME }),
      ),
    ).toBe('not_found')
    w.assign(id, 'ACT-1', 'HOME')
    await syncConnection(w.deps, id)
    expect(
      await codeOf(() =>
        assignAccount(w.deps, w.admin, id, accountId, { primarySpaceId: SPACE.BIZ }),
      ),
    ).toBe('has_transactions')
  })

  /**
   * Function: guessAccountType(name)
   * Inputs:   typical bank account names
   * Expected: a sensible type for each, and "other" when nothing matches
   */
  it('guesses an account type from its name', () => {
    const g = guessAccountType
    expect([
      g('Visa Signature Card'),
      g('Everyday Checking'),
      g('High Yield Savings'),
      g('Home Mortgage'),
      g('Roth IRA'),
      g('Brokerage Account'),
      g('Mystery'),
    ]).toEqual(['credit_card', 'checking', 'savings', 'loan', 'retirement', 'brokerage', 'other'])
  })
})

describe('syncConnection: upsert and balances (steps 3, 4 and 6)', () => {
  /**
   * Function: syncConnection(deps, connectionId)
   * Inputs:   an assigned HOME account and a bank reporting two transactions (-12.34 and +100.00)
   *           and a balance of 5000.00
   * Expected: both inserted as bank-fed transactions with ONE default split each, in the account's
   *           Space, uncategorized, summing to the amount; today's balance is saved as a "sync"
   *           snapshot; the connection records the sync time and no error
   */
  it('inserts new transactions with one default split and records the balance', async () => {
    const w = makeSyncWorld()
    const id = await w.connect([checking([])])
    const acct = w.assign(id, 'ACT-1', 'HOME')
    w.bank.returns([
      sfAccount({
        id: 'ACT-1',
        name: 'Everyday Checking',
        balanceCents: 500000,
        transactions: [
          sfTxn({ id: 'T1', amountCents: -1234, description: 'COFFEE' }),
          sfTxn({ id: 'T2', amountCents: 10000, description: 'PAYROLL' }),
        ],
      }),
    ])
    const s = await syncConnection(w.deps, id)
    expect(s).toMatchObject({ ok: true, accountsSynced: 1, inserted: 2, updated: 0 })
    const t1 = w.repos.transactions.findByExternalId(acct, 'T1')!
    expect(t1.txn).toMatchObject({
      source: 'simplefin',
      amountCents: -1234,
      descriptionRaw: 'COFFEE',
      pending: false,
      status: 'active',
    })
    expect(t1.splits.map((x) => [x.spaceId, x.amountCents, x.categoryId])).toEqual([
      [SPACE.HOME, -1234, null],
    ])
    expect(w.repos.transactions.findInvariantViolations()).toEqual([])
    expect(w.repos.balances.listForAccount(acct)[0]).toMatchObject({
      date: '2030-01-15',
      balanceCents: 500000,
      source: 'sync',
    })
    expect(w.repos.connections.findById(id)).toMatchObject({
      lastSyncedAt: '2030-01-15T12:00:00.000Z',
      lastError: null,
      status: 'active',
    })
  })

  /**
   * Function: syncConnection(...) (idempotence)
   * Inputs:   the same bank response synced three times
   * Expected: the first inserts, the next two change nothing (no duplicates, no updates)
   */
  it('is safe to run repeatedly: syncing the same data adds nothing', async () => {
    const w = makeSyncWorld()
    const id = await w.connect([checking([])])
    const acct = w.assign(id, 'ACT-1', 'HOME')
    w.bank.returns([checking()])
    await syncConnection(w.deps, id)
    w.advance(DAY)
    const again = await syncConnection(w.deps, id)
    w.advance(DAY)
    const third = await syncConnection(w.deps, id)
    expect([again.inserted, again.updated, third.inserted, third.updated]).toEqual([0, 0, 0, 0])
    expect(w.repos.transactions.countForAccount(acct)).toBe(1)
  })

  /**
   * Function: syncConnection(...) (what we ask the bank for)
   * Inputs:   a first sync, then another one a day later
   * Expected: first asks for pending transactions from 90 days back; the next asks from 14 days
   *           before the last sync (overlap), pending included
   */
  it('asks for 89 days the first time, then 14 days of overlap', async () => {
    const w = makeSyncWorld()
    const id = await w.connect([checking([])])
    w.assign(id, 'ACT-1', 'HOME')
    w.bank.returns([checking([])])
    const before = w.bank.fetches.length
    await syncConnection(w.deps, id)
    const first = w.bank.fetches[before]!.opts
    expect(first.pending).toBe(true)
    expect(first.startDate!.getTime()).toBe(
      Date.parse('2030-01-15T12:00:00Z') - FIRST_SYNC_DAYS * DAY,
    )
    w.advance(DAY)
    await syncConnection(w.deps, id)
    expect(w.bank.fetches.at(-1)!.opts.startDate!.getTime()).toBe(
      Date.parse('2030-01-15T12:00:00Z') - OVERLAP_DAYS * DAY,
    )
  })

  /**
   * Function: syncConnection(...) (accounts not set up for syncing)
   * Inputs:   the bank reports an assigned account, an unassigned one, and a brand-new one
   * Expected: only the assigned account gets transactions; the unassigned is skipped; the new one
   *           is added unassigned (newAccounts = 1) with no transactions
   */
  it('syncs only assigned accounts and quietly adds new ones unassigned', async () => {
    const w = makeSyncWorld()
    const id = await w.connect([checking([]), sfAccount({ id: 'ACT-2', name: 'Savings' })])
    w.assign(id, 'ACT-1', 'HOME')
    w.bank.returns([
      checking(),
      sfAccount({ id: 'ACT-2', name: 'Savings', transactions: [sfTxn({ id: 'S1' })] }),
      sfAccount({ id: 'ACT-3', name: 'New one', transactions: [sfTxn({ id: 'N1' })] }),
    ])
    const s = await syncConnection(w.deps, id)
    expect([s.accountsSynced, s.newAccounts, s.inserted]).toEqual([1, 1, 1])
    const a3 = w.repos.accounts.findByExternal(id, 'ACT-3')!
    expect(a3).toMatchObject({ primarySpaceId: null, syncEnabled: false })
    expect(w.repos.transactions.countForAccount(a3.id)).toBe(0)
  })

  /**
   * Function: syncConnection(...) (changes to a held transaction)
   * Inputs:   a held transaction whose amount later changes on the bank side (one split)
   * Expected: its amount AND its single split follow the new amount, and splits still balance
   */
  it('updates the amount of a one-split transaction and its split together', async () => {
    const w = makeSyncWorld()
    const id = await w.connect([checking([])])
    const acct = w.assign(id, 'ACT-1', 'HOME')
    w.bank.returns([checking([sfTxn({ id: 'T1', amountCents: -1000, pending: true })])])
    await syncConnection(w.deps, id)
    w.advance(DAY)
    w.bank.returns([checking([sfTxn({ id: 'T1', amountCents: -1250, pending: false })])])
    const s = await syncConnection(w.deps, id)
    expect(s.updated).toBe(1)
    const t = w.repos.transactions.findByExternalId(acct, 'T1')!
    expect(t.txn).toMatchObject({ amountCents: -1250, pending: false })
    expect(t.splits.map((x) => x.amountCents)).toEqual([-1250])
    expect(w.repos.transactions.findInvariantViolations()).toEqual([])
  })

  /**
   * Function: syncConnection(...) (user edits are protected)
   * Inputs:   a synced transaction the user categorized and split, then the bank re-sends it with a
   *           different amount
   * Expected: the user's splits are NOT overwritten and the amount is not changed; the transaction
   *           is flagged "needs review" and counted in flagged
   */
  it("does not overwrite a user's split with a new bank amount; flags it instead", async () => {
    const w = makeSyncWorld()
    const id = await w.connect([checking([])])
    const acct = w.assign(id, 'ACT-1', 'HOME')
    w.bank.returns([checking([sfTxn({ id: 'T1', amountCents: -1000 })])])
    await syncConnection(w.deps, id)
    const txnId = w.repos.transactions.findByExternalId(acct, 'T1')!.txn.id
    updateTransaction(w.deps, w.admin, SPACE.HOME, txnId, {
      splits: [
        { spaceId: SPACE.HOME, amountCents: -600 },
        { spaceId: SPACE.HOME, amountCents: -400 },
      ],
    })
    w.advance(DAY)
    w.bank.returns([checking([sfTxn({ id: 'T1', amountCents: -1100 })])])
    const s = await syncConnection(w.deps, id)
    const t = w.repos.transactions.findById(txnId)!
    expect(t.txn).toMatchObject({ amountCents: -1000, needsReview: true, userEdited: true })
    expect(t.splits.map((x) => x.amountCents)).toEqual([-600, -400])
    expect(s.flagged).toBe(1)
  })

  /**
   * Function: syncConnection(...) (time zones)
   * Inputs:   a transaction posted 2030-01-10 03:00 UTC, synced with the zone America/New_York
   * Expected: it is dated 2030-01-09 (the household's calendar day), per data-model.md
   */
  it("dates transactions in the household's time zone", async () => {
    const w = makeSyncWorld()
    w.deps.timeZone = 'America/New_York'
    const id = await w.connect([checking([])])
    const acct = w.assign(id, 'ACT-1', 'HOME')
    w.bank.returns([
      checking([
        sfTxn({ id: 'T1', postedEpoch: Math.floor(Date.parse('2030-01-10T03:00:00Z') / 1000) }),
      ]),
    ])
    await syncConnection(w.deps, id)
    expect(w.repos.transactions.findByExternalId(acct, 'T1')!.txn.date).toBe('2030-01-09')
  })
})

describe('syncConnection: pending reconciliation (step 5)', () => {
  const setup = async () => {
    const w = makeSyncWorld()
    const id = await w.connect([checking([])])
    const acct = w.assign(id, 'ACT-1', 'HOME')
    return { w, id, acct }
  }

  /**
   * Function: syncConnection(...) (pending replaced by a posted transaction)
   * Inputs:   a pending coffee (-1000) the user split and categorized; the next sync the bank drops
   *           it and sends a posted coffee with a NEW id, same amount, 2 days later
   * Expected: the posted transaction exists with the pending one's splits and category carried over;
   *           the pending is marked removed and superseded by the posted one; exactly one active
   *           transaction remains
   */
  it('carries categories from a vanished pending to the posted transaction', async () => {
    const { w, id, acct } = await setup()
    w.bank.returns([
      checking([
        sfTxn({
          id: 'PEND-1',
          pending: true,
          amountCents: -1000,
          postedEpoch: 0,
          transactedEpoch: noon('2030-01-10'),
        }),
      ]),
    ])
    await syncConnection(w.deps, id)
    const pendingId = w.repos.transactions.findByExternalId(acct, 'PEND-1')!.txn.id
    const dining = w.repos.categories.listForSpace(SPACE.HOME)[0]?.id ?? null
    w.repos.categories.create({ id: 'cat-x', spaceId: SPACE.HOME, name: 'Coffee', kind: 'expense' })
    updateTransaction(w.deps, w.admin, SPACE.HOME, pendingId, {
      splits: [{ spaceId: SPACE.HOME, amountCents: -1000, categoryId: 'cat-x' }],
    })
    expect(dining).toBeNull() // (no seeded categories in this world; we created one above)

    w.advance(2 * DAY)
    w.bank.returns([
      checking([sfTxn({ id: 'POST-9', amountCents: -1000, postedEpoch: noon('2030-01-12') })]),
    ])
    const s = await syncConnection(w.deps, id)
    expect(s).toMatchObject({ inserted: 1, carriedOver: 1, removed: 0 })
    const posted = w.repos.transactions.findByExternalId(acct, 'POST-9')!
    expect(posted.splits.map((x) => [x.categoryId, x.amountCents])).toEqual([['cat-x', -1000]])
    expect(w.repos.transactions.findById(pendingId)!.txn).toMatchObject({
      status: 'removed',
      supersededBy: posted.txn.id,
    })
    const active = w.repos.transactions.listForSpace(SPACE.HOME, {}, { limit: 50, offset: 0 }).rows
    expect(active.map((r) => r.txn.id)).toEqual([posted.txn.id])
  })

  /**
   * Function: syncConnection(...) (pending that simply vanished)
   * Inputs:   a pending transaction the bank later stops listing, with no posted match
   * Expected: it is marked removed (leaves the lists) and counted in removed
   */
  it('removes a pending transaction that disappears without a replacement', async () => {
    const { w, id, acct } = await setup()
    w.bank.returns([
      checking([
        sfTxn({ id: 'PEND-1', pending: true, amountCents: -777, description: 'GAS STATION' }),
      ]),
    ])
    await syncConnection(w.deps, id)
    w.advance(DAY)
    w.bank.returns([checking([])])
    const s = await syncConnection(w.deps, id)
    expect(s.removed).toBe(1)
    expect(w.repos.transactions.findByExternalId(acct, 'PEND-1')!.txn.status).toBe('removed')
  })

  /**
   * Function: syncConnection(...) (edited pending that vanished)
   * Inputs:   a pending transaction the user edited (payee), which the bank later stops listing
   * Expected: it stays active and is flagged "needs review" instead of being removed
   */
  it('keeps and flags an edited pending transaction that disappears', async () => {
    const { w, id, acct } = await setup()
    w.bank.returns([
      checking([
        sfTxn({ id: 'PEND-1', pending: true, amountCents: -500, description: 'LUNCH SPOT' }),
      ]),
    ])
    await syncConnection(w.deps, id)
    const txnId = w.repos.transactions.findByExternalId(acct, 'PEND-1')!.txn.id
    updateTransaction(w.deps, w.admin, SPACE.HOME, txnId, { payee: 'Lunch Spot' })
    w.advance(DAY)
    w.bank.returns([checking([])])
    const s = await syncConnection(w.deps, id)
    expect(s).toMatchObject({ removed: 0, flagged: 1 })
    expect(w.repos.transactions.findById(txnId)!.txn).toMatchObject({
      status: 'active',
      needsReview: true,
    })
  })

  /**
   * Function: syncConnection(...) (linked transfer on a vanished pending)
   * Inputs:   a pending outgoing transfer leg linked to a deposit on another account; the pending
   *           disappears
   * Expected: the pending is removed, its transfer link is deleted (no dangling link), and the
   *           deposit loses the Transfer category, since it is no longer a transfer
   */
  it('unlinks a transfer when its pending side is removed', async () => {
    const { w, id, acct } = await setup()
    const sav = w.repos.accounts.findByExternal(id, 'ACT-1')!.id
    expect(sav).toBe(acct)
    w.bank.returns([
      checking([
        sfTxn({ id: 'PEND-1', pending: true, amountCents: -5000, description: 'TRANSFER OUT' }),
      ]),
    ])
    await syncConnection(w.deps, id)
    const out = w.repos.transactions.findByExternalId(acct, 'PEND-1')!.txn.id
    w.repos.accounts.create({
      id: 'manual-sav',
      name: 'Savings',
      type: 'savings',
      currency: 'USD',
      primarySpaceId: SPACE.HOME,
    })
    createTransaction(w.deps, w.admin, SPACE.HOME, {
      accountId: 'manual-sav',
      date: '2030-01-10',
      amountCents: 5000,
      description: 'In',
    })
    const inId = w.repos.transactions.listForAccountSince('manual-sav', '2030-01-01')[0]!.txn.id
    seedCategories(w.deps, SPACE.HOME, 'personal')
    linkTransfer(w.deps, w.admin, SPACE.HOME, out, inId)
    const inCategory = () => w.repos.transactions.findById(inId)!.splits[0]!.categoryId
    expect(inCategory()).not.toBeNull()
    w.advance(DAY)
    w.bank.returns([checking([])])
    await syncConnection(w.deps, id)
    expect(w.repos.transfers.findByTransaction(out)).toBeUndefined()
    expect(inCategory()).toBeNull()
  })
})

describe('syncConnection: transfers', () => {
  /**
   * Inputs:   two bank accounts in HOME report -5000 "TRANSFER OUT" and +5000 the same day
   * Expected: after one sync they are linked, even though one account is read before the other
   */
  it('links both sides once every account is in', async () => {
    const w = makeSyncWorld()
    const report = (withTxns: boolean) => [
      checking(
        withTxns ? [sfTxn({ id: 'O1', amountCents: -5000, description: 'TRANSFER OUT' })] : [],
      ),
      sfAccount({
        id: 'ACT-2',
        name: 'Savings',
        transactions: withTxns
          ? [sfTxn({ id: 'I1', amountCents: 5000, description: 'TRANSFER IN' })]
          : [],
      }),
    ]
    w.bank.returns(report(false))
    const id = await w.connect(report(false))
    const first = w.assign(id, 'ACT-1', 'HOME')
    w.assign(id, 'ACT-2', 'HOME')
    w.bank.returns(report(true))
    await syncConnection(w.deps, id)
    const out = w.repos.transactions.findByExternalId(first, 'O1')!.txn.id
    expect(w.repos.transfers.findByTransaction(out)).toMatchObject({ createdBy: 'auto' })
  })
})

describe('syncConnection: errors, limits and safety (step 7)', () => {
  /**
   * Function: syncConnection(...) (bank rejects our access)
   * Inputs:   the bank answers "auth_failed" (403)
   * Expected: ok = false with the message; the connection status becomes "error" with lastError;
   *           no transactions change
   */
  it('marks the connection as errored when access is revoked', async () => {
    const w = makeSyncWorld()
    const id = await w.connect([checking([])])
    w.assign(id, 'ACT-1', 'HOME')
    w.bank.fail(new SimpleFinError('auth_failed', 'Access was revoked; connect again.'))
    const s = await syncConnection(w.deps, id)
    expect(s).toMatchObject({ ok: false, error: 'Access was revoked; connect again.' })
    expect(w.repos.connections.findById(id)).toMatchObject({
      status: 'error',
      lastError: 'Access was revoked; connect again.',
    })
  })

  /**
   * Function: syncConnection(...) (temporary failure, then recovery)
   * Inputs:   a network failure, then a good response
   * Expected: after the failure the connection stays active with lastError set and no sync time;
   *           after success lastError is cleared and the sync time is set
   */
  it('records a temporary failure and clears it on the next success', async () => {
    const w = makeSyncWorld()
    const id = await w.connect([checking([])])
    w.assign(id, 'ACT-1', 'HOME')
    w.bank.fail(new SimpleFinError('network', 'Could not reach SimpleFIN.'))
    await syncConnection(w.deps, id)
    expect(w.repos.connections.findById(id)).toMatchObject({
      status: 'active',
      lastError: 'Could not reach SimpleFIN.',
      lastSyncedAt: null,
    })
    w.bank.returns([checking([])])
    await syncConnection(w.deps, id)
    expect(w.repos.connections.findById(id)).toMatchObject({
      lastError: null,
      lastSyncedAt: '2030-01-15T12:00:00.000Z',
    })
  })

  /**
   * Function: syncConnection(...) (server messages)
   * Inputs:   the bank returns an account fine plus an errlist "con.auth" message
   * Expected: the account still syncs; the message is kept as a warning in lastError; because it
   *           is an auth problem the connection status becomes "error"
   */
  it('keeps the data and flags the connection when the bank reports an auth problem', async () => {
    const w = makeSyncWorld()
    const id = await w.connect([checking([])])
    w.assign(id, 'ACT-1', 'HOME')
    w.bank.returns(
      [checking()],
      [
        {
          code: 'con.auth',
          msg: 'Please sign in to your bank again',
          connId: 'c',
          accountId: null,
        },
      ],
    )
    const s = await syncConnection(w.deps, id)
    expect(s.inserted).toBe(1)
    expect(w.repos.connections.findById(id)).toMatchObject({
      status: 'error',
      lastError: 'Please sign in to your bank again',
    })
  })

  /**
   * Function: syncConnection(...) (account with unreadable data)
   * Inputs:   one account has a transaction with a fraction-of-a-cent amount (problems listed), a
   *           second account is fine
   * Expected: the bad account is skipped entirely (nothing half-synced) with its problem as a
   *           warning; the good one syncs; the sync time does NOT move forward (the skipped
   *           account's data is still owed)
   */
  it('skips an account it cannot read cleanly and does not advance the sync window', async () => {
    const w = makeSyncWorld()
    const id = await w.connect([checking([]), sfAccount({ id: 'ACT-2', name: 'Savings' })])
    w.assign(id, 'ACT-1', 'HOME')
    w.assign(id, 'ACT-2', 'HOME')
    w.bank.returns([
      sfAccount({
        id: 'ACT-1',
        name: 'Everyday Checking',
        transactions: [sfTxn({ id: 'A' })],
        problems: ['Everyday Checking: Amount has a fraction of a cent'],
      }),
      sfAccount({ id: 'ACT-2', name: 'Savings', transactions: [sfTxn({ id: 'B' })] }),
    ])
    const s = await syncConnection(w.deps, id)
    expect([s.accountsSynced, s.inserted]).toEqual([1, 1])
    expect(s.warnings.join(' ')).toContain('fraction of a cent')
    expect(w.repos.connections.findById(id)!.lastSyncedAt).toBeNull()
  })

  /**
   * Function: syncConnection(...) (currency changed)
   * Inputs:   an assigned USD account that the bank now reports in EUR
   * Expected: skipped with a warning; no transactions are written
   */
  it('refuses to mix a changed currency into an account', async () => {
    const w = makeSyncWorld()
    const id = await w.connect([checking([])])
    const acct = w.assign(id, 'ACT-1', 'HOME')
    w.bank.returns([
      sfAccount({
        id: 'ACT-1',
        name: 'Everyday Checking',
        currency: 'EUR',
        transactions: [sfTxn({ id: 'A' })],
      }),
    ])
    const s = await syncConnection(w.deps, id)
    expect(s.warnings.join(' ')).toContain('currency changed')
    expect(w.repos.transactions.countForAccount(acct)).toBe(0)
  })

  /**
   * Function: syncConnection(deps, id, { manual: true }) (protecting the request allowance)
   * Inputs:   a manual sync right after a sync; then again after 5 minutes
   * Expected: the first is refused with "sync_too_soon" (429) and a retry time; the later one runs
   */
  it("throttles manual syncs so SimpleFIN's allowance is not burned", async () => {
    const w = makeSyncWorld()
    const id = await w.connect([checking([])])
    w.assign(id, 'ACT-1', 'HOME')
    w.bank.returns([checking([])])
    await syncConnection(w.deps, id)
    expect(await codeOf(syncConnection(w.deps, id, { manual: true }))).toBe('sync_too_soon')
    w.advance((MANUAL_SYNC_MIN_SECONDS + 1) * 1000)
    expect((await syncConnection(w.deps, id, { manual: true })).ok).toBe(true)
  })

  /**
   * Function: user edits on synced transactions
   * Inputs:   the user edits a synced transaction's payee; and tries to type a manual transaction
   *           onto the synced account
   * Expected: userEdited becomes true; manual entry on a bank-fed account gives "synced_account"
   */
  it('marks edited transactions and blocks hand-typed ones on bank-fed accounts', async () => {
    const w = makeSyncWorld()
    const id = await w.connect([checking([])])
    const acct = w.assign(id, 'ACT-1', 'HOME')
    w.bank.returns([checking()])
    await syncConnection(w.deps, id)
    const txnId = w.repos.transactions.findByExternalId(acct, 'T1')!.txn.id
    expect(w.repos.transactions.findById(txnId)!.txn.userEdited).toBe(false)
    updateTransaction(w.deps, w.admin, SPACE.HOME, txnId, { payee: 'Corner Cafe' })
    expect(w.repos.transactions.findById(txnId)!.txn.userEdited).toBe(true)
    expect(
      await codeOf(() =>
        createTransaction(w.deps, w.admin, SPACE.HOME, {
          accountId: acct,
          date: '2030-01-10',
          amountCents: -1,
          description: 'x',
        }),
      ),
    ).toBe('synced_account')
  })
})

describe('revokeConnection, listConnections and syncAll', () => {
  /**
   * Function: disconnectConnection(deps, actor, connectionId)
   * Inputs:   a connection with a syncing account, revoked
   * Expected: status "revoked", Access URL cleared, account syncing off but history kept, audited;
   *           syncing a revoked connection gives "revoked" (409)
   */
  it('forgets the Access URL and stops syncing but keeps the data', async () => {
    const w = makeSyncWorld()
    const id = await w.connect([checking([])])
    const acct = w.assign(id, 'ACT-1', 'HOME')
    w.bank.returns([checking()])
    await syncConnection(w.deps, id)
    disconnectConnection(w.deps, w.admin, id)
    expect(w.repos.connections.findById(id)).toMatchObject({
      status: 'revoked',
      accessUrlEnc: null,
    })
    expect(w.repos.accounts.findById(acct)!.syncEnabled).toBe(false)
    expect(w.repos.transactions.countForAccount(acct)).toBe(1)
    expect(w.repos.audit.list({ limit: 50 }).map((a) => a.action)).toContain('connection.revoked')
    expect(await codeOf(syncConnection(w.deps, id))).toBe('revoked')
  })

  /**
   * Function: disconnectConnection(deps, actor, connectionId)
   * Inputs:   a connection whose accounts were found, then a bank that answered with an error
   *           (so its last error says so), disconnected while it still has accounts
   * Expected: it stays as "revoked" so its accounts and history aren't orphaned, but the stale
   *           error is cleared
   */
  it('keeps a connection that has accounts, without its old error', async () => {
    const w = makeSyncWorld()
    const id = await w.connect([checking([])])
    w.repos.connections.update(id, { lastError: 'SimpleFIN answered with status 400.' })
    disconnectConnection(w.deps, w.admin, id)
    expect(w.repos.connections.findById(id)).toMatchObject({
      status: 'revoked',
      accessUrlEnc: null,
      lastError: null,
    })
    expect(listConnections(w.deps)).toHaveLength(1)
  })

  /**
   * Function: disconnectConnection(deps, actor, connectionId)
   * Inputs:   the token is accepted but listing the accounts fails (as in "status 400"), so the
   *           connection has an error and no accounts; it is disconnected
   * Expected: the connection is gone, not left on the list; the Access URL goes with it; the
   *           audit log says it was disconnected, and nothing else could find it
   */
  it('removes a connection that never found any accounts', async () => {
    const w = makeSyncWorld()
    w.bank.fail(new SimpleFinError('http_error', 'SimpleFIN answered with status 400.'))
    const made = await connectSimpleFin(w.deps, w.admin, { setupToken: TOKEN, label: 'Bank' })
    const id = made.connection.id
    expect(made.connection).toMatchObject({
      lastError: expect.stringContaining('400'),
      accounts: [],
    })

    disconnectConnection(w.deps, w.admin, id)
    expect(w.repos.connections.findById(id)).toBeUndefined()
    expect(listConnections(w.deps)).toEqual([])
    const entry = w.repos.audit.list({ limit: 50 }).find((a) => a.action === 'connection.revoked')
    expect(entry).toMatchObject({ targetId: id, meta: { label: 'Bank', removed: true } })
    expect(await codeOf(syncConnection(w.deps, id))).toBe('not_found')
  })

  /**
   * Function: disconnectConnection(deps, actor, connectionId) on one already disconnected
   * Inputs:   a disconnected connection with no accounts (left over from before this change),
   *           and a disconnected one that still has accounts, each disconnected again
   * Expected: the empty one is removed, with its own audit entry; the other is left as it is,
   *           and nothing more is recorded for it
   */
  it('removes an already-disconnected empty connection, and leaves one with accounts', async () => {
    const w = makeSyncWorld()
    const withAccounts = await w.connect([checking([])])
    disconnectConnection(w.deps, w.admin, withAccounts)
    const empty = await w.connect([])
    w.repos.connections.update(empty, { status: 'revoked', accessUrlEnc: null, lastError: 'old' })

    const before = w.repos.audit.list({ limit: 100 }).length
    disconnectConnection(w.deps, w.admin, empty)
    disconnectConnection(w.deps, w.admin, withAccounts)
    expect(w.repos.connections.findById(empty)).toBeUndefined()
    expect(w.repos.connections.findById(withAccounts)).toBeDefined()
    const added = w.repos.audit
      .list({ limit: 100 })
      .slice(0, w.repos.audit.list({ limit: 100 }).length - before)
    expect(added.map((a) => a.action)).toEqual(['connection.removed'])
  })

  /**
   * Function: listConnections(deps)
   * Inputs:   one connection with two accounts
   * Expected: one view with both accounts and NO access URL field of any kind
   */
  it('lists connections without any secret', async () => {
    const w = makeSyncWorld()
    await w.connect([checking([]), sfAccount({ id: 'ACT-2', name: 'Savings' })])
    const list = listConnections(w.deps)
    expect(list).toHaveLength(1)
    expect(list[0]!.accounts).toHaveLength(2)
    expect(JSON.stringify(list)).not.toMatch(/accessUrl|secret-pass|v1:/)
  })

  /**
   * Function: syncAll(deps) (what the scheduler runs)
   * Inputs:   two live connections (one whose bank fails) and one revoked
   * Expected: results for the two live ones only; the failure is reported in its result and does
   *           not stop the other; the revoked one is skipped
   */
  it('syncs every live connection, isolating failures, skipping revoked ones', async () => {
    const w = makeSyncWorld()
    const a = await w.connect([checking([])])
    w.assign(a, 'ACT-1', 'HOME')
    const b = await w.connect([checking([])])
    const c = await w.connect([checking([])])
    disconnectConnection(w.deps, w.admin, c)
    w.bank.returns([checking()])
    const out = await syncAll(w.deps)
    expect(Object.keys(out).sort()).toEqual([a, b].sort())
    expect(out[a]!.ok).toBe(true)
    w.advance(DAY)
    w.bank.fail(new SimpleFinError('network', 'down'))
    const failed = await syncAll(w.deps)
    expect(failed[a]).toMatchObject({ ok: false, error: 'down' })
    expect(failed[b]).toMatchObject({ ok: false })
  })
})

describe('syncConnection: rules on new bank transactions (M4)', () => {
  /**
   * Function: syncConnection(...) with a Space rule
   * Inputs:   a HOME rule "description contains COFFEE -> category Coffee, payee Cafe"; a sync bringing a
   *           COFFEE SHOP purchase and an unrelated one
   * Expected: the coffee transaction is categorized and gets the payee (ruled = 1); the other is untouched;
   *           neither is marked as edited by a person
   */
  it("categorizes new transactions with the Space's rules", async () => {
    const w = makeSyncWorld()
    const id = await w.connect([checking([])])
    const acct = w.assign(id, 'ACT-1', 'HOME')
    w.repos.categories.create({
      id: 'cat-coffee',
      spaceId: SPACE.HOME,
      name: 'Coffee',
      kind: 'expense',
    })
    createRule(w.deps, w.admin, SPACE.HOME, {
      name: 'Coffee',
      priority: 1,
      enabled: true,
      match: 'all',
      conditions: [{ type: 'text', field: 'description', op: 'contains', value: 'coffee' }],
      actions: [
        { type: 'set_category', categoryId: 'cat-coffee' },
        { type: 'set_payee', payee: 'Cafe' },
      ],
    })
    w.bank.returns([
      checking([
        sfTxn({ id: 'T1', description: 'COFFEE SHOP #4' }),
        sfTxn({ id: 'T2', description: 'HARDWARE', amountCents: -900 }),
      ]),
    ])
    const s = await syncConnection(w.deps, id)
    expect(s).toMatchObject({ inserted: 2, ruled: 1 })
    const t1 = w.repos.transactions.findByExternalId(acct, 'T1')!
    expect(t1.txn).toMatchObject({ payee: 'Cafe', userEdited: false })
    expect(t1.splits[0]!.categoryId).toBe('cat-coffee')
    expect(w.repos.transactions.findByExternalId(acct, 'T2')!.splits[0]!.categoryId).toBeNull()
  })
  /**
   * Function: syncConnection(...) (rules do not override carried-over categories)
   * Inputs:   a pending coffee the user categorized by hand as "Other"; the posted version arrives with a new
   *           id, while a rule would say "Coffee"
   * Expected: the posted transaction keeps the user's category (it inherited it), and the rule is not re-run on it
   */
  it("does not re-categorize a posted transaction that inherited a person's choice", async () => {
    const w = makeSyncWorld()
    const id = await w.connect([checking([])])
    const acct = w.assign(id, 'ACT-1', 'HOME')
    w.repos.categories.create({
      id: 'cat-coffee',
      spaceId: SPACE.HOME,
      name: 'Coffee',
      kind: 'expense',
    })
    w.repos.categories.create({
      id: 'cat-other',
      spaceId: SPACE.HOME,
      name: 'Other',
      kind: 'expense',
    })
    w.bank.returns([
      checking([
        sfTxn({
          id: 'PEND',
          pending: true,
          postedEpoch: 0,
          transactedEpoch: noon('2030-01-10'),
          description: 'COFFEE SHOP',
          amountCents: -500,
        }),
      ]),
    ])
    await syncConnection(w.deps, id)
    const pendingId = w.repos.transactions.findByExternalId(acct, 'PEND')!.txn.id
    updateTransaction(w.deps, w.admin, SPACE.HOME, pendingId, {
      splits: [{ spaceId: SPACE.HOME, amountCents: -500, categoryId: 'cat-other' }],
    })
    createRule(w.deps, w.admin, SPACE.HOME, {
      name: 'Coffee',
      priority: 1,
      enabled: true,
      match: 'all',
      conditions: [{ type: 'text', field: 'description', op: 'contains', value: 'coffee' }],
      actions: [{ type: 'set_category', categoryId: 'cat-coffee' }],
    })
    w.advance(2 * DAY)
    w.bank.returns([
      checking([
        sfTxn({
          id: 'POST',
          description: 'COFFEE SHOP',
          amountCents: -500,
          postedEpoch: noon('2030-01-12'),
        }),
      ]),
    ])
    const s = await syncConnection(w.deps, id)
    expect(s).toMatchObject({ carriedOver: 1, ruled: 0 })
    expect(w.repos.transactions.findByExternalId(acct, 'POST')!.splits[0]!.categoryId).toBe(
      'cat-other',
    )
  })
})

describe('bank sync and archived Spaces', () => {
  /**
   * Function: syncConnection, assignAccount
   * Inputs:   an account assigned to BIZ, which is then archived; the bank reports a new purchase;
   *           another account is then assigned to the archived Space; BIZ is restored and synced
   * Expected: nothing is stored while archived and syncing stays switched on; assigning is refused
   *           with space_archived; after restoring, the purchase arrives
   */
  it('leaves an archived Space alone and picks up where it left off', async () => {
    const w = makeSyncWorld()
    const second = sfAccount({ id: 'ACT-2', name: 'Savings' })
    const id = await w.connect([checking([]), second])
    const account = w.assign(id, 'ACT-1', 'BIZ')
    w.repos.spaces.update('space-biz', { archivedAt: '2030-01-15T00:00:00.000Z' })
    w.bank.returns([checking(), second])
    await syncConnection(w.deps, id)
    expect(w.repos.transactions.countForAccount(account)).toBe(0)
    expect(w.repos.accounts.findById(account)!.syncEnabled).toBe(true)
    expect(() => w.assign(id, 'ACT-2', 'BIZ')).toThrow('space_archived')
    w.repos.spaces.update('space-biz', { archivedAt: null })
    w.bank.returns([checking(), second])
    await syncConnection(w.deps, id)
    expect(w.repos.transactions.countForAccount(account)).toBe(1)
  })
})

describe('SimpleFIN request budget and fetch window', () => {
  /** How many requests Pond has counted for a connection in the last 24 hours. */
  const used = (w: ReturnType<typeof makeSyncWorld>, id: string) =>
    (w.repos.settings.get('global', '', `simplefin.requests.${id}`) as number[]).length

  const retryAt = async (p: Promise<unknown>) => {
    try {
      await p
    } catch (e) {
      return e instanceof LedgerError ? (e.extra.retryAt as string) : 'other'
    }
    return 'no error'
  }

  /**
   * Function: syncConnection(deps, id, { manual: true }) with the daily request budget
   * Inputs:   one request to connect and three for the first sync (89 days, in slices); then
   *           manual syncs five minutes apart until one is refused
   * Expected: the 13th request in a day is refused with "daily_limit" and a retry time one day
   *           after the first; no request reaches the bank; a scheduled sync (limit 20) still runs
   */
  it('stops manual syncs at 12 requests in 24 hours but leaves room for the schedule', async () => {
    const w = makeSyncWorld()
    const id = await w.connect([checking([])])
    w.assign(id, 'ACT-1', 'HOME')
    w.bank.returns([checking([])])
    const first = w.deps.now().toISOString()
    await syncConnection(w.deps, id)
    while (used(w, id) < MANUAL_REQUEST_LIMIT) {
      w.advance((MANUAL_SYNC_MIN_SECONDS + 1) * 1000)
      expect((await syncConnection(w.deps, id, { manual: true })).ok).toBe(true)
    }
    const fetches = w.bank.fetches.length
    w.advance((MANUAL_SYNC_MIN_SECONDS + 1) * 1000)
    expect(await retryAt(syncConnection(w.deps, id, { manual: true }))).toBe(
      new Date(Date.parse(first) + 24 * 60 * 60 * 1000).toISOString(),
    )
    expect(await codeOf(syncConnection(w.deps, id, { manual: true }))).toBe('daily_limit')
    expect(w.bank.fetches).toHaveLength(fetches) // a refused sync makes no request
    expect((await syncConnection(w.deps, id)).ok).toBe(true) // scheduled: 13 of 20
  })

  /**
   * Function: syncConnection(deps, id) (scheduled) and the 24-hour window
   * Inputs:   scheduled syncs until refused; then a day passes
   * Expected: refused after 20 requests; allowed again once the old requests are a day old
   */
  it('stops scheduled syncs at 20 requests and recovers as requests age out', async () => {
    const w = makeSyncWorld()
    const id = await w.connect([checking([])])
    w.assign(id, 'ACT-1', 'HOME')
    w.bank.returns([checking([])])
    while (used(w, id) < SCHEDULED_REQUEST_LIMIT) await syncConnection(w.deps, id)
    expect(await codeOf(syncConnection(w.deps, id))).toBe('daily_limit')
    w.advance(DAY + 1000)
    expect((await syncConnection(w.deps, id)).ok).toBe(true)
  })

  /**
   * Function: the budget per connection, and across restarts
   * Inputs:   one connection uses its allowance; a second connection syncs; the counts are
   *           read back from settings by a fresh call
   * Expected: the second is unaffected; the count is kept in settings (so a restart keeps it)
   */
  it('counts each connection separately and keeps the count in settings', async () => {
    const w = makeSyncWorld()
    const a = await w.connect([checking([])])
    const b = await w.connect([checking([])])
    w.assign(a, 'ACT-1', 'HOME')
    w.bank.returns([checking([])])
    while (used(w, a) < SCHEDULED_REQUEST_LIMIT) await syncConnection(w.deps, a)
    expect(await codeOf(syncConnection(w.deps, a))).toBe('daily_limit')
    expect(w.repos.settings.get('global', '', `simplefin.requests.${a}`)).toHaveLength(
      SCHEDULED_REQUEST_LIMIT,
    )
    expect(w.repos.settings.get('global', '', `simplefin.requests.${b}`)).toHaveLength(1)
    expect(await codeOf(discoverAccounts(w.deps, a))).toBe('daily_limit')
  })

  /**
   * Function: syncAll(deps) when a connection is over its budget
   * Inputs:   a connection with 20 requests today
   * Expected: its entry is not ok and carries the sentence meant for people, not the code
   */
  it('reports the daily limit in plain words from the scheduled run', async () => {
    const w = makeSyncWorld()
    const id = await w.connect([checking([])])
    w.assign(id, 'ACT-1', 'HOME')
    w.bank.returns([checking([])])
    while (used(w, id) < SCHEDULED_REQUEST_LIMIT) await syncConnection(w.deps, id)
    const out = await syncAll(w.deps)
    expect(out[id]!.ok).toBe(false)
    expect(out[id]!.error).toMatch(/about 24 times a day\. Try again after \d/)
  })

  /**
   * Function: syncConnection(deps, id), the start date after a long gap
   * Inputs:   the last sync was 120 days ago
   * Expected: the request starts 89 days back, not 120 (SimpleFIN's window is 90 days) and the
   *           result says older history couldn't be fetched
   */
  it('never asks SimpleFIN for more than 89 days, and says so after a long gap', async () => {
    const w = makeSyncWorld()
    const id = await w.connect([checking([])])
    w.assign(id, 'ACT-1', 'HOME')
    w.bank.returns([checking([])])
    await syncConnection(w.deps, id)
    w.advance(120 * DAY)
    const s = await syncConnection(w.deps, id)
    // 89 days is asked for in three slices; the first starts at the farthest SimpleFIN allows.
    expect(w.bank.fetches.at(-3)!.opts.startDate!.getTime()).toBe(
      w.deps.now().getTime() - FIRST_SYNC_DAYS * DAY,
    )
    expect(s.warnings.join(' ')).toContain('long time since the last sync')
  })

  /**
   * Function: syncConnection(deps, id), a gap just under the limit
   * Inputs:   the last sync was 70 days ago (70 + 14 overlap = 84 days, within 89)
   * Expected: the usual 14 days of overlap (asked for in three slices) and no warning
   */
  it('keeps the normal overlap when the gap is small enough', async () => {
    const w = makeSyncWorld()
    const id = await w.connect([checking([])])
    w.assign(id, 'ACT-1', 'HOME')
    w.bank.returns([checking([])])
    await syncConnection(w.deps, id)
    const last = w.deps.now().getTime()
    w.advance(70 * DAY)
    const s = await syncConnection(w.deps, id)
    expect(w.bank.fetches.at(-3)!.opts.startDate!.getTime()).toBe(last - OVERLAP_DAYS * DAY)
    expect(s.warnings).toEqual([])
  })

  /**
   * Function: disconnectConnection removing an empty connection
   * Inputs:   a connection with no accounts and some counted requests
   * Expected: the connection is removed and so are its request counts
   */
  it('forgets the request counts of a removed connection', async () => {
    const w = makeSyncWorld()
    const id = await w.connect([])
    expect(w.repos.settings.get('global', '', `simplefin.requests.${id}`)).toHaveLength(1)
    disconnectConnection(w.deps, w.admin, id)
    expect(w.repos.settings.get('global', '', `simplefin.requests.${id}`)).toBeUndefined()
  })
})

describe('SimpleFIN history in slices', () => {
  const at = (iso: string) => new Date(iso)

  /**
   * Function: sliceWindow(start, end)
   * Inputs:   2 days; exactly 40 days; 89 days
   * Expected: one slice with no end; one slice with no end; three slices that meet end to end
   *           (40, 40 and 9 days), the last with no end
   */
  it('cuts a window into slices of at most 40 days that meet end to end', () => {
    const end = at('2030-03-01T00:00:00Z')
    const ago = (days: number) => new Date(end.getTime() - days * DAY)
    expect(sliceWindow(ago(2), end)).toEqual([{ startDate: ago(2) }])
    expect(sliceWindow(ago(SLICE_DAYS), end)).toEqual([{ startDate: ago(SLICE_DAYS) }])
    const s = sliceWindow(ago(89), end)
    expect(s).toHaveLength(3)
    expect(s[0]).toEqual({ startDate: ago(89), endDate: ago(49) })
    expect(s[1]).toEqual({ startDate: ago(49), endDate: ago(9) })
    expect(s[2]).toEqual({ startDate: ago(9) })
    for (const slice of s.slice(0, -1)) {
      expect(slice.endDate!.getTime() - slice.startDate.getTime()).toBeLessThanOrEqual(
        SLICE_DAYS * DAY,
      )
    }
  })

  /**
   * Function: mergeSlices(parts)
   * Inputs:   two slices; account A has T1 and T2 in the first and T2 and T3 in the second, with
   *           a newer balance in the second; the same message in both
   * Expected: A has T1, T2, T3 once each and the second balance; the message appears once
   */
  it('joins the slices, keeping each transaction once and the newest balance', () => {
    const msg = { code: 'x', msg: 'note', connId: null, accountId: null }
    const merged = mergeSlices([
      {
        accounts: [
          sfAccount({
            id: 'A',
            balanceCents: 100,
            transactions: [sfTxn({ id: 'T1' }), sfTxn({ id: 'T2' })],
          }),
        ],
        messages: [msg],
      },
      {
        accounts: [
          sfAccount({
            id: 'A',
            balanceCents: 200,
            transactions: [sfTxn({ id: 'T2' }), sfTxn({ id: 'T3' })],
          }),
        ],
        messages: [msg],
      },
    ])
    expect(merged.accounts).toHaveLength(1)
    expect(merged.accounts[0]!.transactions.map((t) => t.id)).toEqual(['T1', 'T2', 'T3'])
    expect(merged.accounts[0]!.balanceCents).toBe(200)
    expect(merged.messages).toHaveLength(1)
  })

  /**
   * Function: syncConnection(deps, id), first sync and a daily one
   * Inputs:   a first sync (89 days); a sync twelve hours later
   * Expected: three requests, each at most 40 days, only the last without an end date; then one
   *           request with no end date; every request is counted
   */
  it('asks for a long history in slices and a daily sync in one request', async () => {
    const w = makeSyncWorld()
    const id = await w.connect([checking([])])
    w.assign(id, 'ACT-1', 'HOME')
    w.bank.returns([checking([])])
    const before = w.bank.fetches.length
    await syncConnection(w.deps, id)
    const first = w.bank.fetches.slice(before).map((f) => f.opts)
    expect(first).toHaveLength(3)
    expect(first.map((o) => o.endDate !== undefined)).toEqual([true, true, false])
    for (const o of first) expect(o.pending).toBe(true)
    const requests = w.bank.fetches.length
    w.advance(DAY / 2)
    await syncConnection(w.deps, id)
    expect(w.bank.fetches.length).toBe(requests + 1)
    expect(w.bank.fetches.at(-1)!.opts.endDate).toBeUndefined()
    expect(
      (w.repos.settings.get('global', '', `simplefin.requests.${id}`) as number[]).length,
    ).toBe(1 + 3 + 1)
  })

  /**
   * Function: checkRequestBudget(deps, id, kind, count) for a run of several requests
   * Inputs:   10 requests used, a run needing 3, manual (limit 12); then a run needing 2
   * Expected: the run of 3 is refused (would reach 13), with a retry time when the oldest request
   *           that must go is a day old; the run of 2 is allowed
   */
  it('refuses a run that would pass the limit as a whole', async () => {
    const w = makeSyncWorld()
    const id = await w.connect([])
    for (let i = 0; i < 9; i++) recordRequest(w.deps, id)
    expect(used(w, id)).toBe(10)
    const check = (count: number) => codeOf(() => checkRequestBudget(w.deps, id, 'manual', count))
    expect(await check(3)).toBe('daily_limit')
    expect(await check(2)).toBe('no error')
  })

  const used = (w: ReturnType<typeof makeSyncWorld>, id: string) =>
    (w.repos.settings.get('global', '', `simplefin.requests.${id}`) as number[]).length
})

describe('matchAccount (a bank account the person already made by hand)', () => {
  const setup = async () => {
    const w = makeSyncWorld()
    w.repos.accounts.create(
      buildAccount({ id: 'mine', name: 'My checking', primarySpaceId: SPACE.HOME }),
    )
    const typed = createTransaction(w.deps, w.admin, SPACE.HOME, {
      accountId: 'mine',
      date: '2030-01-09',
      amountCents: -1000,
      description: 'coffee with Sam',
    })
    const id = await w.connect([checking()])
    const found = w.repos.accounts.findByExternal(id, 'ACT-1')!.id
    return { w, id, found, typed: typed.id }
  }

  /**
   * Function: listConnections, matchAccount(deps, actor, connectionId, accountId, existingId),
   *           then syncConnection
   * Inputs:   a hand-made account holding a -10.00 coffee typed on Jan 9; a bank account reporting
   *           -10.00 on Jan 10 (T1) and -5.00 (T2)
   * Expected: the match is offered, then: one account left, fed by the bank; T1 is the typed
   *           transaction (bank's date and text, the typed text kept as payee) and only T2 is new;
   *           syncing again changes nothing
   */
  it('keeps the person’s account and doesn’t add what they already entered', async () => {
    const { w, id, found, typed } = await setup()
    expect(listConnections(w.deps)[0]!.accounts[0]!.matches).toEqual([
      { id: 'mine', name: 'My checking', spaceId: SPACE.HOME },
    ])
    matchAccount(w.deps, w.admin, id, found, 'mine')
    expect(w.repos.accounts.findById(found)).toBeUndefined()
    expect(w.repos.accounts.findById('mine')).toMatchObject({
      connectionId: id,
      externalId: 'ACT-1',
      isManual: false,
      syncEnabled: true,
    })
    w.bank.returns([
      checking([sfTxn({ id: 'T1' }), sfTxn({ id: 'T2', amountCents: -500, description: 'TEA' })]),
    ])
    expect(await syncConnection(w.deps, id)).toMatchObject({ inserted: 1, updated: 1 })
    expect(w.repos.transactions.countForAccount('mine')).toBe(2)
    expect(w.repos.transactions.findById(typed)!.txn).toMatchObject({
      externalId: 'T1',
      source: 'simplefin',
      date: '2030-01-10',
      descriptionRaw: 'COFFEE SHOP',
      payee: 'coffee with Sam',
    })
    expect(await syncConnection(w.deps, id)).toMatchObject({ inserted: 0, updated: 0 })
  })

  /**
   * Function: matchAccount (refusals)
   * Inputs:   a bank account already given a Space; an unknown account; a euro account; an
   *           archived one
   * Expected: "has_transactions" for the tracked one, "cannot_match" for the others; nothing moves
   */
  it('refuses a tracked bank account and accounts that can’t take it', async () => {
    const { w, id, found } = await setup()
    w.repos.accounts.create(
      buildAccount({ id: 'eur', currency: 'EUR', primarySpaceId: SPACE.HOME }),
    )
    w.repos.accounts.create(buildAccount({ id: 'old', primarySpaceId: SPACE.HOME }))
    w.repos.accounts.update('old', { archivedAt: '2030-01-01T00:00:00.000Z' })
    for (const other of ['ghost', 'eur', 'old']) {
      expect(await codeOf(() => matchAccount(w.deps, w.admin, id, found, other)), other).toBe(
        'cannot_match',
      )
    }
    w.assign(id, 'ACT-1', 'HOME')
    expect(await codeOf(() => matchAccount(w.deps, w.admin, id, found, 'mine'))).toBe(
      'has_transactions',
    )
    expect(w.repos.accounts.findById('mine')!.connectionId).toBeNull()
  })
})
