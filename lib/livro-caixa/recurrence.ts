import { parseDateOnly, toISODate } from './dates'

export type Frequency = 'monthly' | 'weekly' | 'yearly'
export type RecurrenceStatus = 'active' | 'paused' | 'cancelled'

/** Trava contra geração em massa (ex.: início em 1990 por engano). */
export const MAX_OCCURRENCES = 1000

const FREQUENCIES: Frequency[] = ['monthly', 'weekly', 'yearly']

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate()
}

function nth(frequency: Frequency, start: Date, n: number): Date {
  const y = start.getUTCFullYear()
  const m = start.getUTCMonth()
  const d = start.getUTCDate()
  if (frequency === 'weekly') return new Date(Date.UTC(y, m, d + 7 * n))
  const [ty, tm] = frequency === 'monthly'
    ? [y + Math.floor((m + n) / 12), (m + n) % 12]
    : [y + n, m]
  // Sempre ancorado no dia inicial (31 → 28/30 nos meses curtos, sem "deslizar").
  return new Date(Date.UTC(ty, tm, Math.min(d, daysInMonth(ty, tm))))
}

export function occurrenceDates(p: {
  frequency: Frequency
  startDate: string
  endDate: string | null
  from: string
  to: string
}): string[] {
  if (!FREQUENCIES.includes(p.frequency)) throw new Error('Frequência inválida')
  const start = parseDateOnly(p.startDate)
  const end = p.endDate ? parseDateOnly(p.endDate) : null
  if (end && end.getTime() < start.getTime()) throw new Error('A data final é anterior à inicial')
  const from = parseDateOnly(p.from).getTime()
  const to = parseDateOnly(p.to)
  const limit = Math.min(to.getTime(), end ? end.getTime() : Infinity)

  const out: string[] = []
  for (let n = 0; n < 100_000; n++) {
    const date = nth(p.frequency, start, n)
    if (date.getTime() > limit) break
    if (date.getTime() >= from) out.push(toISODate(date))
  }
  return out
}

/** Datas que ainda não viraram lançamento. Idempotente: rodar de novo devolve vazio. */
export function missingOccurrences(p: {
  frequency: Frequency
  startDate: string
  endDate: string | null
  status: RecurrenceStatus
  upTo: string
  existing: string[]
}): string[] {
  if (p.status !== 'active') return []
  const have = new Set(p.existing)
  return occurrenceDates({ frequency: p.frequency, startDate: p.startDate, endDate: p.endDate, from: p.startDate, to: p.upTo })
    .filter(d => !have.has(d))
    .slice(0, MAX_OCCURRENCES)
}
