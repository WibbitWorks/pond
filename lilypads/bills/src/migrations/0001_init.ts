import { defineMigration } from '@pond/sdk'

/**
 * The bills, and the times one was marked paid by hand. Both per Space.
 *
 * `next_date` is the oldest date not yet paid. `anchor_day` is the day of the month the bill
 * really falls on, so a bill on the 31st goes back to the 31st after February.
 */
export default defineMigration('0001_init', (m) => {
  m.createTable('bills', {
    columns: {
      name: 'text',
      amount_cents: 'integer',
      amount_varies: 'boolean',
      every: 'text',
      next_date: 'text',
      anchor_day: 'integer',
      paused: 'boolean',
    },
  })
  m.createTable('marks', {
    columns: {
      bill_id: 'text',
      due_date: 'text',
      amount_cents: 'integer',
      paid_date: 'text',
    },
    indexes: [{ columns: ['bill_id', 'due_date'], unique: true }],
  })
})
