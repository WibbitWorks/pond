import { describe, expect, it } from 'vitest'
import { openDb, runMigrations } from '../db/index'
import { createDrizzleRepos } from './drizzle'

describe('drizzle transactions.listForSpace(spaceId, filters, page)', () => {
  /**
   * Inputs:   an empty migrated database; the query plans SQLite chooses for the count and the rows
   * Expected: both look up each transaction's own splits (splits_txn_idx). Using the Space index
   *           reads all of a Space's splits for every other Space's transaction, which froze a
   *           Raspberry Pi with 25,000 transactions in two Spaces.
   */
  it("finds a transaction's splits by transaction, not by Space", () => {
    const handle = openDb(':memory:')
    runMigrations(handle)
    const seen: string[] = []
    const prepare = handle.sqlite.prepare.bind(handle.sqlite)
    handle.sqlite.prepare = ((sql: string) => (seen.push(sql), prepare(sql))) as typeof prepare

    createDrizzleRepos(handle).transactions.listForSpace('space', {}, { limit: 50, offset: 0 })

    const plans = seen
      .filter((sql) => sql.includes('"splits"') && sql.includes('exists'))
      .map((sql) => {
        const args = Array(sql.split('?').length - 1).fill('x')
        const rows = prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...args) as { detail: string }[]
        return rows.map((r) => r.detail).join(' | ')
      })
    expect(plans).toHaveLength(2)
    for (const plan of plans) {
      expect(plan).toContain('splits_txn_idx')
      expect(plan).not.toContain('splits_space_idx')
    }
    handle.sqlite.close()
  })
})
