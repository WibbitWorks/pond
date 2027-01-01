import { createTestPad } from '@pond/sdk/testing'
import { describe, expect, it } from 'vitest'
import { padModule } from './index'
import { following, totals, upcoming } from './logic'

type Listed = {
  bills: { id: string; name: string; nextDate: string; paused: boolean }[]
  due: {
    billId: string
    dueDate: string
    status: string
    canPay: boolean
    markId: string | null
    canUndo: boolean
    confirmation: string | null
  }[]
  totals: { monthlyCents: number; yearlyCents: number }
}

const rent = {
  name: 'Rent',
  amountCents: 120000,
  amountVaries: false,
  every: 'monthly',
  nextDate: '2030-06-01',
}

async function setup() {
  const t = await createTestPad(padModule)
  const add = async (body: object = rent) =>
    ((await t.call('POST', '/bills', { body })).body as { id: string }).id
  const list = async (today: string) =>
    (await t.call('GET', '/bills', { role: 'viewer', query: { today } })).body as Listed
  const paid = (id: string, dueDate: string) =>
    t.call('POST', '/bills/:id/paid', { params: { id }, body: { dueDate, today: dueDate } })
  return { t, add, list, paid }
}

describe('following(date, every, anchorDay)', () => {
  /**
   * Inputs:   a monthly bill on the 31st, from January; each other period from one date
   * Expected: February gives its last day and March goes back to the 31st; weeks add days
   */
  it('keeps the day of the month through short months', () => {
    expect(following('2030-01-31', 'monthly', 31)).toBe('2030-02-28')
    expect(following('2030-02-28', 'monthly', 31)).toBe('2030-03-31')
    expect(following('2030-12-29', 'weekly', 29)).toBe('2031-01-05')
    expect(following('2030-06-01', 'biweekly', 1)).toBe('2030-06-15')
    expect(following('2030-11-30', 'quarterly', 30)).toBe('2031-02-28')
    expect(following('2028-02-29', 'yearly', 29)).toBe('2029-02-28')
  })
})

describe('totals(bills) and upcoming(bill, today)', () => {
  /**
   * Inputs:   $10 weekly, $120 yearly and a paused $500 monthly bill
   * Expected: 52 weeks plus the yearly one, a twelfth of that a month; the paused one left out
   */
  it('adds up what bills cost a month and a year', () => {
    expect(
      totals([
        { amountCents: 1000, every: 'weekly', paused: false },
        { amountCents: 12000, every: 'yearly', paused: false },
        { amountCents: 50000, every: 'monthly', paused: true },
      ]),
    ).toEqual({ monthlyCents: 5333, yearlyCents: 64000 })
  })

  /**
   * Inputs:   a weekly bill last due long before today
   * Expected: one overdue date (not one per missed week), then the coming ones; only the oldest
   *           can be marked paid
   */
  it('shows one overdue date, then the next 30 days', () => {
    const got = upcoming({ nextDate: '2030-05-01', every: 'weekly', anchorDay: 1 }, '2030-06-01')
    expect(got[0]).toEqual({ dueDate: '2030-05-01', status: 'not_seen', canPay: true })
    expect(got.slice(1).map((d) => d.dueDate)).toEqual([
      '2030-06-05',
      '2030-06-12',
      '2030-06-19',
      '2030-06-26',
    ])
    expect(got.slice(1).every((d) => d.status === 'due' && !d.canPay)).toBe(true)
  })
})

describe('Bills pad routes', () => {
  /**
   * Function: POST /bills, POST /bills/:id/paid, DELETE /bills/:id/paid/:markId
   * Inputs:   monthly rent due June 1; marked paid twice for the same date; then undone
   * Expected: the next date moves to July 1 and June shows Paid; the second press is refused;
   *           undoing brings June back as due
   */
  it('marks a date paid once, and undoes it', async () => {
    const { t, add, list, paid } = await setup()
    const id = await add()
    expect((await paid(id, '2030-06-01')).status).toBe(200)
    expect((await paid(id, '2030-06-01')).status).toBe(409)

    let r = await list('2030-06-02')
    expect(r.bills[0]!.nextDate).toBe('2030-07-01')
    expect(r.due.map((d) => [d.dueDate, d.status])).toEqual([
      ['2030-06-01', 'paid'],
      ['2030-07-01', 'due'],
    ])

    const undone = await t.call('DELETE', '/bills/:id/paid/:markId', {
      params: { id, markId: r.due[0]!.markId! },
    })
    expect(undone.status).toBe(200)
    r = await list('2030-06-02')
    expect(r.bills[0]!.nextDate).toBe('2030-06-01')
    expect(r.due[0]).toMatchObject({ dueDate: '2030-06-01', status: 'not_seen', canPay: true })
  })

  /**
   * Function: DELETE /bills/:id/paid/:markId
   * Inputs:   two dates marked paid; an undo of the older one
   * Expected: refused, so paid dates stay in order; only the newer one offers Undo
   */
  it('only undoes the latest paid date', async () => {
    const { t, add, list, paid } = await setup()
    const id = await add({ ...rent, every: 'weekly' })
    await paid(id, '2030-06-01')
    await paid(id, '2030-06-08')
    const [older, newer] = (await list('2030-06-09')).due
    expect(older!.canUndo).toBe(false)
    expect(newer!.canUndo).toBe(true)
    const refused = await t.call('DELETE', '/bills/:id/paid/:markId', {
      params: { id, markId: older!.markId! },
    })
    expect(refused.status).toBe(409)
    const marks = await t.call('DELETE', '/bills/:id/paid/:markId', {
      params: { id, markId: 'no-such-mark' },
    })
    expect(marks.status).toBe(404)
  })

  /**
   * Function: POST /bills/:id/paid, PATCH /bills/:id/paid/:markId, GET /bills/:id/paid
   * Inputs:   a date paid with a confirmation number, a later one without; then the second given
   *           a number, a viewer trying to change one, one that is too long, and an emptied one
   * Expected: the history lists both newest first with their numbers, trimmed; the viewer and the
   *           long one are refused; an empty box removes the number
   */
  it('keeps a confirmation number with each payment', async () => {
    const { t, add, list } = await setup()
    const id = await add()
    await t.call('POST', '/bills/:id/paid', {
      params: { id },
      body: { dueDate: '2030-06-01', today: '2030-06-01', confirmation: '  AB12-9XZ ' },
    })
    await t.call('POST', '/bills/:id/paid', {
      params: { id },
      body: { dueDate: '2030-07-01', today: '2030-07-02' },
    })
    const history = async () =>
      (
        (await t.call('GET', '/bills/:id/paid', { role: 'viewer', params: { id } })).body as {
          payments: { markId: string; dueDate: string; confirmation: string | null }[]
        }
      ).payments
    const [july, june] = await history()
    expect([july!.confirmation, june!.confirmation]).toEqual([null, 'AB12-9XZ'])
    expect((await list('2030-07-01')).due[0]!.confirmation).toBe('AB12-9XZ')

    const params = { id, markId: july!.markId }
    const change = (confirmation: string, role: 'viewer' | 'editor' = 'editor') =>
      t.call('PATCH', '/bills/:id/paid/:markId', { role, params, body: { confirmation } })
    expect((await change('X1', 'viewer')).status).toBe(403)
    expect((await change('x'.repeat(61))).status).toBe(400)
    expect((await change('777QRS')).status).toBe(200)
    expect((await history())[0]!.confirmation).toBe('777QRS')
    await change('')
    expect((await history())[0]!.confirmation).toBeNull()
  })

  /**
   * Function: PATCH /bills/:id
   * Inputs:   a bill on the 31st, saved again with the same date, then paused
   * Expected: February's date still returns to the 31st; a paused bill isn't due or counted
   */
  it('keeps the day when saved again, and leaves a paused bill out', async () => {
    const { t, add, list, paid } = await setup()
    const id = await add({ ...rent, nextDate: '2030-01-31' })
    await paid(id, '2030-01-31')
    await t.call('PATCH', '/bills/:id', { params: { id }, body: { nextDate: '2030-02-28' } })
    await paid(id, '2030-02-28')
    expect((await list('2030-03-01')).bills[0]!.nextDate).toBe('2030-03-31')

    await t.call('PATCH', '/bills/:id', { params: { id }, body: { paused: true } })
    const r = await list('2030-03-01')
    expect(r.totals.yearlyCents).toBe(0)
    expect(r.due.filter((d) => d.status !== 'paid')).toEqual([])
  })

  /**
   * Function: POST /bills and DELETE /bills/:id
   * Inputs:   a viewer adding; a date that doesn't exist; a zero amount; then deleting a paid bill
   * Expected: 403, 400, 400; the deleted bill and its paid dates are gone
   */
  it('checks the role and the values, and deletes cleanly', async () => {
    const { t, add, list, paid } = await setup()
    expect((await t.call('POST', '/bills', { role: 'viewer', body: rent })).status).toBe(403)
    for (const body of [
      { ...rent, nextDate: '2030-02-30' },
      { ...rent, amountCents: 0 },
    ])
      expect((await t.call('POST', '/bills', { body })).status).toBe(400)
    const id = await add()
    await paid(id, '2030-06-01')
    expect((await t.call('DELETE', '/bills/:id', { params: { id } })).status).toBe(200)
    expect(await list('2030-06-02')).toMatchObject({ bills: [], due: [] })
  })
})
