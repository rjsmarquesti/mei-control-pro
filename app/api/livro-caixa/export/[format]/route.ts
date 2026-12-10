export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import { audit, authenticate, badRequest, isResponse, notFound, requirePlan, serverError } from '@/lib/livro-caixa/access'
import { loadLivro } from '@/lib/livro-caixa/report-data'
import { parsePeriod } from '@/lib/livro-caixa/reports'
import { exportFileName, livroToCsv, livroToPdf, livroToXlsx } from '@/lib/livro-caixa/exporters'
import { toISODate } from '@/lib/livro-caixa/dates'

type Ctx = { params: { format: string } }

const TYPES = {
  csv: 'text/csv; charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
} as const
type Format = keyof typeof TYPES

function nowSP(): string {
  const parts = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(new Date())
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? ''
  return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}`
}

/** Exportação do livro caixa (Pro+). Rate limit de 10/min por IP em middleware.ts. */
export async function GET(req: NextRequest, { params }: Ctx) {
  const auth = await authenticate(req)
  if (isResponse(auth)) return auth
  if (!Object.prototype.hasOwnProperty.call(TYPES, params.format)) return notFound()
  const format = params.format as Format
  const denied = requirePlan(auth.plan, 'pro')
  if (denied) return denied

  const sp = req.nextUrl.searchParams
  let period
  try {
    period = parsePeriod({ month: sp.get('month'), year: sp.get('year'), from: sp.get('from'), to: sp.get('to') })
  } catch (e) {
    return badRequest(e instanceof Error ? e.message : 'Período inválido')
  }

  try {
    const { report, truncated, businessName } = await loadLivro(auth.userId, period)
    const meta = { businessName, period, generatedAt: nowSP(), truncated }
    const body: BodyInit = format === 'csv'
      ? livroToCsv(report, meta)
      : format === 'xlsx'
        ? new Uint8Array(await livroToXlsx(report, meta))
        : new Uint8Array(await livroToPdf(report, meta))

    await audit(req, auth.userId, 'livro_caixa.export', undefined, undefined, {
      format, from: toISODate(period.from), to: toISODate(period.to), rows: report.rows.length,
    })
    return new NextResponse(body, {
      status: 200,
      headers: {
        'Content-Type': TYPES[format],
        'Content-Disposition': `attachment; filename="${exportFileName(period, format)}"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (err) {
    return serverError(`export.${format}`, err)
  }
}
