export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { authenticate, badRequest, isResponse, serverError } from '@/lib/livro-caixa/access'
import { annualRevenue, limitStatus, resultByCompetence, summarizePeriod, type CashEntry } from '@/lib/livro-caixa/calc'
import { competenceOf, monthRange, parseDateOnly, todaySP, toISODate } from '@/lib/livro-caixa/dates'
import { materializeRecurrences } from '@/lib/livro-caixa/recurrences'

const MAX_ROWS = 50_000
const D = Prisma.Decimal

export async function GET(req: NextRequest) {
  const auth = await authenticate(req)
  if (isResponse(auth)) return auth

  const monthParam = req.nextUrl.searchParams.get('month') ?? todaySP().slice(0, 7)
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(monthParam)
  if (!m) return badRequest('Mês inválido (use AAAA-MM)')
  const year = Number(m[1])
  const month = Number(m[2])

  try {
    // Gera as ocorrências de recorrência que venceram (só Pro+). Falha aqui nunca derruba o painel.
    await materializeRecurrences({ onlyUserId: auth.userId }).catch(e => console.error('[livro-caixa] dashboard.materialize:', e instanceof Error ? e.name : 'erro'))

    const [profile, rows] = await Promise.all([
      prisma.businessProfile.findUnique({ where: { userId: auth.userId } }),
      prisma.transaction.findMany({
        where: { userId: auth.userId, status: { in: ['completed', 'pending'] } },
        select: { type: true, value: true, date: true, status: true, competence: true, category: true },
        take: MAX_ROWS,
      }),
    ])
    const entries: (CashEntry & { category: string })[] = rows.map(r => ({
      type: r.type === 'expense' ? 'expense' : 'revenue',
      value: r.value,
      date: r.date,
      status: r.status,
      competence: r.competence,
      category: r.category,
    }))
    const opening = { openingBalance: profile?.openingBalance ?? null, openingBalanceDate: profile?.openingBalanceDate ?? null }
    const fix = (d: Prisma.Decimal) => d.toFixed(2)

    const { from, to } = monthRange(year, month)
    const period = summarizePeriod({ ...opening, entries, from, to })
    const comp = resultByCompetence(entries, from, to)

    // saldo atual = tudo o que foi pago/recebido até hoje (São Paulo)
    const tomorrow = new Date(parseDateOnly(todaySP()).getTime() + 86_400_000)
    const balance = summarizePeriod({ ...opening, entries, from: tomorrow, to: tomorrow }).previousBalance

    let pendingCount = 0
    let pendingRev = new D(0)
    let pendingExp = new D(0)
    for (const e of entries) {
      if (e.status !== 'pending') continue
      pendingCount++
      if (e.type === 'revenue') pendingRev = pendingRev.plus(e.value as Prisma.Decimal)
      else pendingExp = pendingExp.plus(e.value as Prisma.Decimal)
    }

    const evolution = Array.from({ length: 12 }, (_, i) => {
      const r = monthRange(year, i + 1)
      const x = resultByCompetence(entries, r.from, r.to)
      return { month: `${year}-${String(i + 1).padStart(2, '0')}`, revenues: fix(x.revenues), expenses: fix(x.expenses), result: fix(x.result) }
    })

    const byCategory = new Map<string, Prisma.Decimal>()
    for (const e of entries) {
      if (e.type !== 'expense') continue
      const c = (e.competence ?? competenceOf(e.date)).getTime()
      if (c < competenceOf(from).getTime() || c > to.getTime()) continue
      byCategory.set(e.category, (byCategory.get(e.category) ?? new D(0)).plus(e.value as Prisma.Decimal))
    }
    const expensesByCategory = Array.from(byCategory, ([category, total]) => ({ category, total: fix(total) }))
      .sort((a, b) => Number(b.total) - Number(a.total))

    const annual = annualRevenue(entries, year)
    const status = limitStatus(annual, profile?.annualLimit ?? null)

    return NextResponse.json({
      asOf: todaySP(),
      balance: fix(balance),
      month: {
        from: toISODate(from),
        to: toISODate(to),
        previousBalance: fix(period.previousBalance),
        revenues: fix(period.revenues),
        expenses: fix(period.expenses),
        netCash: fix(period.netCash),
        finalBalance: fix(period.finalBalance),
        pendingRevenues: fix(period.pendingRevenues),
        pendingExpenses: fix(period.pendingExpenses),
        competence: { revenues: fix(comp.revenues), expenses: fix(comp.expenses), result: fix(comp.result) },
      },
      pending: { count: pendingCount, revenues: fix(pendingRev), expenses: fix(pendingExp) },
      evolution,
      expensesByCategory,
      limit: {
        year,
        annualRevenue: fix(annual),
        annualLimit: profile?.annualLimit ? fix(profile.annualLimit) : null,
        percent: status.percent,
        level: status.level,
        source: profile?.limitSource ?? null,
        sourceDate: profile?.limitSourceDate ? toISODate(profile.limitSourceDate) : null,
      },
      truncated: rows.length >= MAX_ROWS,
    })
  } catch (err) {
    return serverError('dashboard', err)
  }
}
