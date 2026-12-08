export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import { authenticate, badRequest, isResponse, notFound, serverError } from '@/lib/livro-caixa/access'
import { loadLivro, loadReportEntries } from '@/lib/livro-caixa/report-data'
import {
  expensesByCategoryReport, monthlyResultReport, parsePeriod, pendingReport, revenuesReport,
} from '@/lib/livro-caixa/reports'
import { todaySP, toISODate } from '@/lib/livro-caixa/dates'

type Ctx = { params: { kind: string } }

const KINDS = ['livro', 'receitas', 'despesas-por-categoria', 'resultado-mensal', 'pendentes'] as const
type Kind = (typeof KINDS)[number]

/** Relatórios em tela: liberados em todos os planos. Só as exportações exigem Pro+. */
export async function GET(req: NextRequest, { params }: Ctx) {
  const auth = await authenticate(req)
  if (isResponse(auth)) return auth
  if (!(KINDS as readonly string[]).includes(params.kind)) return notFound()
  const kind = params.kind as Kind

  const sp = req.nextUrl.searchParams
  let period: ReturnType<typeof parsePeriod> | null = null
  if (kind !== 'pendentes') {
    try {
      period = parsePeriod({ month: sp.get('month'), year: sp.get('year'), from: sp.get('from'), to: sp.get('to') })
    } catch (e) {
      return badRequest(e instanceof Error ? e.message : 'Período inválido')
    }
    if (kind === 'resultado-mensal' && period.kind !== 'year') return badRequest('Informe year (AAAA) para o resultado mensal')
  }

  try {
    const meta = { kind, period: period ? { from: toISODate(period.from), to: toISODate(period.to) } : null }

    if (kind === 'livro') {
      const { report, truncated } = await loadLivro(auth.userId, period!)
      return NextResponse.json({ ...meta, ...report, truncated })
    }

    if (kind === 'receitas') {
      const data = await loadReportEntries(auth.userId, { type: 'revenue', status: 'completed', date: { gte: period!.from, lte: period!.to } })
      return NextResponse.json({ ...meta, ...revenuesReport(data.entries, period!.from, period!.to), truncated: data.truncated })
    }

    if (kind === 'despesas-por-categoria') {
      const data = await loadReportEntries(auth.userId, { type: 'expense', status: { in: ['completed', 'pending'] } })
      return NextResponse.json({ ...meta, ...expensesByCategoryReport(data.entries, period!.from, period!.to), truncated: data.truncated })
    }

    if (kind === 'resultado-mensal') {
      const data = await loadReportEntries(auth.userId, { status: { in: ['completed', 'pending'] } })
      return NextResponse.json({ ...meta, ...monthlyResultReport(data.entries, period!.from.getUTCFullYear()), truncated: data.truncated })
    }

    const data = await loadReportEntries(auth.userId, { status: 'pending' })
    return NextResponse.json({ ...meta, ...pendingReport(data.entries, todaySP()), truncated: data.truncated })
  } catch (err) {
    return serverError(`report.${kind}`, err)
  }
}
