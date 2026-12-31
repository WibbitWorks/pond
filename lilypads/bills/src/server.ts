import { MAX_LIMIT, PadError, definePad, z, type Row, type TableApi } from '@pond/sdk'
import {
  EVERY,
  SOON_DAYS,
  addDays,
  dayOfMonth,
  following,
  isRealDate,
  totals,
  upcoming,
  type Every,
} from './logic.js'

const day = z.string().refine(isRealDate, 'Use a date like 2030-06-15')
const fields = {
  name: z.string().trim().min(1).max(80),
  amountCents: z.number().int().min(1).max(100_000_000_00),
  amountVaries: z.boolean(),
  every: z.enum(EVERY),
  nextDate: day,
}
/** Whatever the biller handed out: letters, numbers, dashes. Empty means none. */
const confirmation = z
  .string()
  .trim()
  .max(60)
  .transform((s) => s || null)

/** Every row of a table, read a page at a time so nothing is silently cut off. */
async function allRows(table: TableApi): Promise<Row[]> {
  const rows: Row[] = []
  for (;;) {
    const page = await table.find({
      orderBy: [['created_at', 'asc']],
      limit: MAX_LIMIT,
      offset: rows.length,
    })
    rows.push(...page)
    if (page.length < MAX_LIMIT) return rows
  }
}

const toBill = (r: Row) => ({
  id: r.id as string,
  name: r.name as string,
  amountCents: r.amount_cents as number,
  amountVaries: r.amount_varies as boolean,
  every: r.every as Every,
  nextDate: r.next_date as string,
  anchorDay: r.anchor_day as number,
  paused: r.paused as boolean,
})

export default definePad({
  register(ctx) {
    // The person's own date comes with the request, so "today" is theirs.
    ctx.router.get('/bills', { role: 'viewer', query: z.object({ today: day }) }, async (req) => {
      const [billRows, marks] = await Promise.all([
        allRows(req.db.table('bills')),
        allRows(req.db.table('marks')),
      ])
      const bills = billRows.map(toBill).sort((a, b) => a.name.localeCompare(b.name))
      const today = req.query.today
      const since = addDays(today, -SOON_DAYS)

      // Only the latest paid date of a bill can be undone, so dates stay in order.
      const latest = new Map<string, string>()
      for (const m of marks) {
        const id = m.bill_id as string
        if ((latest.get(id) ?? '') < (m.due_date as string)) latest.set(id, m.due_date as string)
      }

      const byId = new Map(bills.map((b) => [b.id, b]))
      const paid = marks.flatMap((m) => {
        const bill = byId.get(m.bill_id as string)
        const dueDate = m.due_date as string
        if (!bill || dueDate < since) return []
        return [
          {
            billId: bill.id,
            name: bill.name,
            dueDate,
            amountCents: m.amount_cents as number,
            amountVaries: bill.amountVaries,
            status: 'paid' as const,
            canPay: false,
            markId: m.id as string,
            canUndo: latest.get(bill.id) === dueDate,
            confirmation: (m.confirmation as string | null) ?? null,
          },
        ]
      })
      const open = bills
        .filter((b) => !b.paused)
        .flatMap((b) =>
          upcoming(b, today)
            // A date already paid isn't also due (the bill's date was set back by hand).
            .filter((u) => !paid.some((p) => p.billId === b.id && p.dueDate === u.dueDate))
            .map((u) => ({
              billId: b.id,
              name: b.name,
              amountCents: b.amountCents,
              amountVaries: b.amountVaries,
              markId: null,
              canUndo: false,
              confirmation: null,
              ...u,
            })),
        )
      const due = [...paid, ...open].sort(
        (a, b) => a.dueDate.localeCompare(b.dueDate) || a.name.localeCompare(b.name),
      )
      return {
        bills: bills.map(({ anchorDay: _, ...b }) => b),
        due,
        totals: totals(bills),
      }
    })

    ctx.router.post('/bills', { role: 'editor', body: z.object(fields) }, async (req) => {
      const b = req.body
      const row = await req.db.table('bills').insert({
        name: b.name,
        amount_cents: b.amountCents,
        amount_varies: b.amountVaries,
        every: b.every,
        next_date: b.nextDate,
        anchor_day: dayOfMonth(b.nextDate),
        paused: false,
      })
      await req.audit.record({
        action: 'bill.created',
        targetType: 'bill',
        targetId: row.id as string,
      })
      return { id: row.id }
    })

    ctx.router.patch(
      '/bills/:id',
      { role: 'editor', body: z.object({ ...fields, paused: z.boolean() }).partial() },
      async (req) => {
        const table = req.db.table('bills')
        const bill = await table.findOne({ id: req.params.id! })
        if (!bill) throw new PadError(404, 'not_found')
        const b = req.body
        const patch: Record<string, string | number | boolean> = {}
        if (b.name !== undefined) patch.name = b.name
        if (b.amountCents !== undefined) patch.amount_cents = b.amountCents
        if (b.amountVaries !== undefined) patch.amount_varies = b.amountVaries
        if (b.every !== undefined) patch.every = b.every
        if (b.paused !== undefined) patch.paused = b.paused
        // The day of the month moves only with a new date, not when the same one is saved again.
        if (b.nextDate !== undefined && b.nextDate !== bill.next_date) {
          patch.next_date = b.nextDate
          patch.anchor_day = dayOfMonth(b.nextDate)
        }
        if (Object.keys(patch).length > 0) {
          await table.update({ id: req.params.id! }, patch)
          await req.audit.record({
            action: 'bill.changed',
            targetType: 'bill',
            targetId: req.params.id!,
          })
        }
        return { ok: true }
      },
    )

    ctx.router.delete('/bills/:id', { role: 'editor' }, async (req) => {
      if ((await req.db.table('bills').delete({ id: req.params.id! })) === 0)
        throw new PadError(404, 'not_found')
      await req.db.table('marks').delete({ bill_id: req.params.id! })
      await req.audit.record({
        action: 'bill.deleted',
        targetType: 'bill',
        targetId: req.params.id!,
      })
      return { ok: true }
    })

    ctx.router.post(
      '/bills/:id/paid',
      {
        role: 'editor',
        body: z.object({ dueDate: day, today: day, confirmation: confirmation.optional() }),
      },
      async (req) => {
        const table = req.db.table('bills')
        const row = await table.findOne({ id: req.params.id! })
        if (!row) throw new PadError(404, 'not_found')
        const bill = toBill(row)
        // Refuses a second press, or a page that is out of date.
        if (bill.paused || req.body.dueDate !== bill.nextDate)
          throw new PadError(409, 'bill_moved_on')
        const marks = req.db.table('marks')
        const where = { bill_id: bill.id, due_date: bill.nextDate }
        const values = {
          amount_cents: bill.amountCents,
          paid_date: req.body.today,
          confirmation: req.body.confirmation ?? null,
        }
        if ((await marks.update(where, values)) === 0) await marks.insert({ ...where, ...values })
        await table.update(
          { id: bill.id },
          { next_date: following(bill.nextDate, bill.every, bill.anchorDay) },
        )
        await req.audit.record({ action: 'bill.paid', targetType: 'bill', targetId: bill.id })
        return { ok: true }
      },
    )

    // Every time one bill was marked paid, newest first, however long ago.
    ctx.router.get('/bills/:id/paid', { role: 'viewer' }, async (req) => {
      if (!(await req.db.table('bills').findOne({ id: req.params.id! })))
        throw new PadError(404, 'not_found')
      const payments = (await allRows(req.db.table('marks')))
        .filter((m) => m.bill_id === req.params.id)
        .map((m) => ({
          markId: m.id as string,
          dueDate: m.due_date as string,
          paidDate: m.paid_date as string,
          amountCents: m.amount_cents as number,
          confirmation: (m.confirmation as string | null) ?? null,
        }))
        .sort((a, b) => b.dueDate.localeCompare(a.dueDate))
      return { payments }
    })

    // The number often arrives after the bill is marked paid, or was typed wrong.
    ctx.router.patch(
      '/bills/:id/paid/:markId',
      { role: 'editor', body: z.object({ confirmation }) },
      async (req) => {
        const changed = await req.db
          .table('marks')
          .update(
            { id: req.params.markId!, bill_id: req.params.id! },
            { confirmation: req.body.confirmation },
          )
        if (changed === 0) throw new PadError(404, 'not_found')
        await req.audit.record({
          action: 'bill.changed',
          targetType: 'bill',
          targetId: req.params.id!,
        })
        return { ok: true }
      },
    )

    ctx.router.delete('/bills/:id/paid/:markId', { role: 'editor' }, async (req) => {
      const marks = req.db.table('marks')
      const mine = (await allRows(marks)).filter((m) => m.bill_id === req.params.id)
      const mark = mine.find((m) => m.id === req.params.markId)
      if (!mark) throw new PadError(404, 'not_found')
      if (mine.some((m) => (m.due_date as string) > (mark.due_date as string)))
        throw new PadError(409, 'bill_moved_on')
      await marks.delete({ id: req.params.markId! })
      await req.db
        .table('bills')
        .update({ id: req.params.id! }, { next_date: mark.due_date as string })
      await req.audit.record({
        action: 'bill.unpaid',
        targetType: 'bill',
        targetId: req.params.id!,
      })
      return { ok: true }
    })
  },
})
