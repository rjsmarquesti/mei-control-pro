/**
 * Regras de cálculo do livro caixa (ver docs/livro-caixa-regras.md).
 *
 * - Saldo de caixa: por data do pagamento (`date`), só lançamentos `completed`.
 * - Resultado e faturamento: por competência, `completed` + `pending`; `cancelled` nunca conta.
 */
import { Prisma } from '@prisma/client'
import { competenceOf } from './dates'
import type { MoneyInput } from './money'

const Decimal = Prisma.Decimal
const ZERO = new Decimal(0)

export interface CashEntry {
  type: 'revenue' | 'expense'
  value: MoneyInput
  date: Date
  status: string
  competence?: Date | null
}

export interface PeriodSummary {
  previousBalance: Prisma.Decimal
  revenues: Prisma.Decimal
  expenses: Prisma.Decimal
  netCash: Prisma.Decimal
  finalBalance: Prisma.Decimal
  pendingRevenues: Prisma.Decimal
  pendingExpenses: Prisma.Decimal
}

export function summarizePeriod(p: {
  openingBalance: MoneyInput | null
  openingBalanceDate: Date | null
  entries: CashEntry[]
  from: Date
  to: Date
}): PeriodSummary {
  const from = p.from.getTime()
  const to = p.to.getTime()
  const start = p.openingBalanceDate ? p.openingBalanceDate.getTime() : null
  let previous = p.openingBalance == null ? ZERO : new Decimal(p.openingBalance)
  let revenues = ZERO
  let expenses = ZERO
  let pendingRevenues = ZERO
  let pendingExpenses = ZERO

  for (const e of p.entries) {
    const t = e.date.getTime()
    const v = new Decimal(e.value)
    if (e.status === 'completed') {
      if (start !== null && t < start) continue // já está dentro do saldo inicial
      if (t < from) previous = e.type === 'revenue' ? previous.plus(v) : previous.minus(v)
      else if (t <= to) {
        if (e.type === 'revenue') revenues = revenues.plus(v)
        else expenses = expenses.plus(v)
      }
    } else if (e.status === 'pending' && t >= from && t <= to) {
      if (e.type === 'revenue') pendingRevenues = pendingRevenues.plus(v)
      else pendingExpenses = pendingExpenses.plus(v)
    }
  }

  const netCash = revenues.minus(expenses)
  return { previousBalance: previous, revenues, expenses, netCash, finalBalance: previous.plus(netCash), pendingRevenues, pendingExpenses }
}

function competenceTime(e: CashEntry): number {
  return (e.competence ?? competenceOf(e.date)).getTime()
}

export function resultByCompetence(entries: CashEntry[], from: Date, to: Date) {
  const lo = competenceOf(from).getTime()
  const hi = to.getTime()
  let revenues = ZERO
  let expenses = ZERO
  for (const e of entries) {
    if (e.status !== 'completed' && e.status !== 'pending') continue
    const c = competenceTime(e)
    if (c < lo || c > hi) continue
    const v = new Decimal(e.value)
    if (e.type === 'revenue') revenues = revenues.plus(v)
    else expenses = expenses.plus(v)
  }
  return { revenues, expenses, result: revenues.minus(expenses) }
}

export function annualRevenue(entries: CashEntry[], year: number): Prisma.Decimal {
  let total = ZERO
  for (const e of entries) {
    if (e.type !== 'revenue') continue
    if (e.status !== 'completed' && e.status !== 'pending') continue
    if (new Date(competenceTime(e)).getUTCFullYear() !== year) continue
    total = total.plus(new Decimal(e.value))
  }
  return total
}

export type LimitLevel = 'unset' | 'ok' | 'attention' | 'critical' | 'exceeded'

/** Faixas de acompanhamento informativo; não é decisão fiscal. */
export function limitStatus(annual: MoneyInput, limit: MoneyInput | null | undefined): { percent: number | null; level: LimitLevel } {
  if (limit == null) return { percent: null, level: 'unset' }
  const lim = new Decimal(limit)
  if (lim.lte(0)) return { percent: null, level: 'unset' }
  const used = new Decimal(annual)
  const percent = used.div(lim).times(100).toDecimalPlaces(2).toNumber()
  let level: LimitLevel = 'ok'
  if (used.gt(lim)) level = 'exceeded'
  else if (used.gte(lim.times('0.9'))) level = 'critical'
  else if (used.gte(lim.times('0.75'))) level = 'attention'
  return { percent, level }
}
