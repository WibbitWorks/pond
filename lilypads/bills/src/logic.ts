/** Date and money arithmetic for bills. Pure, so it can be tested on its own. */

export const EVERY = ['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly'] as const
export type Every = (typeof EVERY)[number]

export const EVERY_LABELS: Record<Every, string> = {
  weekly: 'Every week',
  biweekly: 'Every two weeks',
  monthly: 'Every month',
  quarterly: 'Every three months',
  yearly: 'Every year',
}
const PER_YEAR: Record<Every, number> = {
  weekly: 52,
  biweekly: 26,
  monthly: 12,
  quarterly: 4,
  yearly: 1,
}
const DAYS: Partial<Record<Every, number>> = { weekly: 7, biweekly: 14 }
const MONTHS: Partial<Record<Every, number>> = { monthly: 1, quarterly: 3, yearly: 12 }

/** How far ahead, and how far back, "Due soon" looks. */
export const SOON_DAYS = 30

export function isRealDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}
export const dayOfMonth = (date: string): number => Number(date.slice(8, 10))

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** The date a bill falls on after this one. */
export function following(date: string, every: Every, anchorDay: number): string {
  const days = DAYS[every]
  if (days) return addDays(date, days)
  const year = Number(date.slice(0, 4))
  const month = Number(date.slice(5, 7)) - 1 + MONTHS[every]!
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  return new Date(Date.UTC(year, month, Math.min(anchorDay, last))).toISOString().slice(0, 10)
}

export function totals(bills: { amountCents: number; every: Every; paused: boolean }[]) {
  const yearlyCents = bills
    .filter((b) => !b.paused)
    .reduce((n, b) => n + b.amountCents * PER_YEAR[b.every], 0)
  return { monthlyCents: Math.round(yearlyCents / 12), yearlyCents }
}

/**
 * The unpaid dates to show for one bill: the oldest one if it has passed, then every date from
 * today to 30 days out. Only the first of them can be marked paid, so dates are paid in order.
 */
export function upcoming(
  bill: { nextDate: string; every: Every; anchorDay: number },
  today: string,
): { dueDate: string; status: 'due' | 'not_seen'; canPay: boolean }[] {
  const end = addDays(today, SOON_DAYS)
  const out: { dueDate: string; status: 'due' | 'not_seen'; canPay: boolean }[] = []
  let date = bill.nextDate
  if (date < today) {
    out.push({ dueDate: date, status: 'not_seen', canPay: true })
    while (date < today) date = following(date, bill.every, bill.anchorDay)
  }
  while (date <= end) {
    out.push({ dueDate: date, status: 'due', canPay: date === bill.nextDate })
    date = following(date, bill.every, bill.anchorDay)
  }
  return out
}
