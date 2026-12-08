/**
 * Relatórios do Livro Caixa — funções puras, usadas pelas telas, pelo PDF, pelo CSV e pelo XLSX
 * (assim o número é o mesmo em todo lugar). Regras em docs/livro-caixa-regras.md.
 */
import { Prisma } from '@prisma/client'
import { resultByCompetence, summarizePeriod, type CashEntry } from './calc'
import { competenceOf, monthRange, parseDateOnly, toISODate } from './dates'

const Decimal = Prisma.Decimal
const ZERO = new Decimal(0)
const fix = (v: Prisma.Decimal) => v.toFixed(2)

export interface ReportEntry {
  id: string
  date: Date
  type: string
  description: string
  category: string
  value: Prisma.Decimal | string
  status: string
  paymentMethod?: string | null
  counterparty?: string | null
  documentNumber?: string | null
  competence?: Date | null
}

const asCash = (e: ReportEntry): CashEntry => ({
  type: e.type === 'expense' ? 'expense' : 'revenue',
  value: e.value,
  date: e.date,
  status: e.status,
  competence: e.competence ?? null,
})

// ───────────── período ─────────────

export interface Period { kind: 'month' | 'year' | 'range'; from: Date; to: Date }

const MIN_YEAR = 2000
const MAX_YEAR = 2100

export function parsePeriod(q: { month?: string | null; year?: string | null; from?: string | null; to?: string | null }): Period {
  const month = q.month || undefined
  const year = q.year || undefined
  const from = q.from || undefined
  const to = q.to || undefined
  const given = [month, year, from || to].filter(Boolean).length
  if (given === 0) throw new Error('Informe month, year ou from/to')
  if (given > 1) throw new Error('Use apenas um tipo de período (month, year ou from/to)')

  if (month) {
    const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month)
    if (!m) throw new Error('Mês inválido (use AAAA-MM)')
    const y = Number(m[1])
    if (y < MIN_YEAR || y > MAX_YEAR) throw new Error('Ano fora do intervalo permitido')
    return { kind: 'month', ...monthRange(y, Number(m[2])) }
  }
  if (year) {
    if (!/^\d{4}$/.test(year)) throw new Error('Ano inválido (use AAAA)')
    const y = Number(year)
    if (y < MIN_YEAR || y > MAX_YEAR) throw new Error('Ano fora do intervalo permitido')
    return { kind: 'year', from: new Date(Date.UTC(y, 0, 1)), to: new Date(Date.UTC(y, 11, 31)) }
  }
  if (!from || !to) throw new Error('Informe from e to')
  const f = parseDateOnly(from)
  const t = parseDateOnly(to)
  if (t.getTime() < f.getTime()) throw new Error('A data final é anterior à inicial')
  return { kind: 'range', from: f, to: t }
}

// ───────────── livro caixa (regime de caixa) ─────────────

export interface LivroRow {
  id: string
  date: string
  type: string
  description: string
  category: string
  value: string
  paymentMethod: string | null
  counterparty: string | null
  documentNumber: string | null
  balanceAfter: string
}

export interface LivroReport {
  summary: { previousBalance: string; revenues: string; expenses: string; netCash: string; finalBalance: string }
  rows: LivroRow[]
}

const byDateThenId = (a: ReportEntry, b: ReportEntry) =>
  a.date.getTime() - b.date.getTime() || (BigInt(a.id) < BigInt(b.id) ? -1 : BigInt(a.id) > BigInt(b.id) ? 1 : 0)

export function buildLivroReport(p: {
  openingBalance: Prisma.Decimal | string | null
  openingBalanceDate: Date | null
  entries: ReportEntry[]
  from: Date
  to: Date
}): LivroReport {
  const s = summarizePeriod({
    openingBalance: p.openingBalance,
    openingBalanceDate: p.openingBalanceDate,
    entries: p.entries.map(asCash),
    from: p.from,
    to: p.to,
  })
  const start = p.openingBalanceDate ? p.openingBalanceDate.getTime() : null
  const inPeriod = p.entries
    .filter(e => e.status === 'completed'
      && e.date.getTime() >= p.from.getTime() && e.date.getTime() <= p.to.getTime()
      && (start === null || e.date.getTime() >= start))
    .sort(byDateThenId)

  let running = s.previousBalance
  const rows: LivroRow[] = inPeriod.map(e => {
    const v = new Decimal(e.value)
    running = e.type === 'expense' ? running.minus(v) : running.plus(v)
    return {
      id: e.id,
      date: toISODate(e.date),
      type: e.type,
      description: e.description,
      category: e.category,
      value: fix(v),
      paymentMethod: e.paymentMethod ?? null,
      counterparty: e.counterparty ?? null,
      documentNumber: e.documentNumber ?? null,
      balanceAfter: fix(running),
    }
  })

  return {
    summary: {
      previousBalance: fix(s.previousBalance),
      revenues: fix(s.revenues),
      expenses: fix(s.expenses),
      netCash: fix(s.netCash),
      finalBalance: fix(s.finalBalance),
    },
    rows,
  }
}

// ───────────── despesas por categoria (competência) ─────────────

export function expensesByCategoryReport(entries: ReportEntry[], from: Date, to: Date) {
  const lo = competenceOf(from).getTime()
  const hi = to.getTime()
  const totals = new Map<string, Prisma.Decimal>()
  let sum = ZERO
  for (const e of entries) {
    if (e.type !== 'expense' || (e.status !== 'completed' && e.status !== 'pending')) continue
    const c = (e.competence ?? competenceOf(e.date)).getTime()
    if (c < lo || c > hi) continue
    const v = new Decimal(e.value)
    totals.set(e.category, (totals.get(e.category) ?? ZERO).plus(v))
    sum = sum.plus(v)
  }
  const items = Array.from(totals, ([category, total]) => ({
    category,
    total: fix(total),
    percent: sum.isZero() ? 0 : total.div(sum).times(100).toDecimalPlaces(2).toNumber(),
    _t: total,
  }))
    .sort((a, b) => b._t.comparedTo(a._t) || a.category.localeCompare(b.category, 'pt-BR'))
    .map(({ _t, ...rest }) => rest)
  return { items, total: fix(sum) }
}

// ───────────── resultado mensal (competência) ─────────────

export function monthlyResultReport(entries: ReportEntry[], year: number) {
  const cash = entries.map(asCash)
  let revenues = ZERO
  let expenses = ZERO
  const months = Array.from({ length: 12 }, (_, i) => {
    const r = monthRange(year, i + 1)
    const x = resultByCompetence(cash, r.from, r.to)
    revenues = revenues.plus(x.revenues)
    expenses = expenses.plus(x.expenses)
    return { month: `${year}-${String(i + 1).padStart(2, '0')}`, revenues: fix(x.revenues), expenses: fix(x.expenses), result: fix(x.result) }
  })
  return { months, totals: { revenues: fix(revenues), expenses: fix(expenses), result: fix(revenues.minus(expenses)) } }
}

// ───────────── pendentes ─────────────

export function pendingReport(entries: ReportEntry[], today: string) {
  const rows = entries
    .filter(e => e.status === 'pending')
    .sort(byDateThenId)
    .map(e => ({
      id: e.id,
      date: toISODate(e.date),
      type: e.type,
      description: e.description,
      category: e.category,
      value: fix(new Decimal(e.value)),
      counterparty: e.counterparty ?? null,
      overdue: toISODate(e.date) < today,
    }))
  let revenues = ZERO, expenses = ZERO, overdueRevenues = ZERO, overdueExpenses = ZERO
  for (const r of rows) {
    const v = new Decimal(r.value)
    if (r.type === 'expense') { expenses = expenses.plus(v); if (r.overdue) overdueExpenses = overdueExpenses.plus(v) }
    else { revenues = revenues.plus(v); if (r.overdue) overdueRevenues = overdueRevenues.plus(v) }
  }
  return {
    rows,
    totals: { revenues: fix(revenues), expenses: fix(expenses), overdueRevenues: fix(overdueRevenues), overdueExpenses: fix(overdueExpenses) },
  }
}

// ───────────── receitas por período (regime de caixa) ─────────────

export function revenuesReport(entries: ReportEntry[], from: Date, to: Date) {
  const rows = entries
    .filter(e => e.type !== 'expense' && e.status === 'completed'
      && e.date.getTime() >= from.getTime() && e.date.getTime() <= to.getTime())
    .sort(byDateThenId)
    .map(e => ({
      id: e.id,
      date: toISODate(e.date),
      description: e.description,
      category: e.category,
      value: fix(new Decimal(e.value)),
      paymentMethod: e.paymentMethod ?? null,
      counterparty: e.counterparty ?? null,
    }))
  const total = rows.reduce((acc, r) => acc.plus(r.value), ZERO)
  return { rows, total: fix(total) }
}
