/**
 * Leitura dos lançamentos para relatórios/exportações. Sempre filtrada pelo dono (userId do token).
 */
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { buildLivroReport, type Period, type ReportEntry } from './reports'

/** Mesmo teto do painel: acima disso o resultado é marcado como `truncated`. */
export const MAX_REPORT_ROWS = 50_000

export async function loadReportEntries(
  userId: string,
  where: Prisma.TransactionWhereInput = {},
): Promise<{ entries: ReportEntry[]; truncated: boolean }> {
  const rows = await prisma.transaction.findMany({
    where: { ...where, userId },
    select: {
      id: true, date: true, type: true, description: true, category: true, value: true, status: true,
      paymentMethod: true, counterparty: true, documentNumber: true, competence: true,
    },
    orderBy: { id: 'asc' },
    take: MAX_REPORT_ROWS,
  })
  return {
    entries: rows.map(r => ({ ...r, id: String(r.id) })),
    truncated: rows.length >= MAX_REPORT_ROWS,
  }
}

/** Livro caixa de um período + nome da empresa (usado pela tela e pelas exportações). */
export async function loadLivro(userId: string, period: Period) {
  const [profile, data] = await Promise.all([
    prisma.businessProfile.findUnique({ where: { userId } }),
    loadReportEntries(userId, { status: 'completed', date: { lte: period.to } }),
  ])
  const report = buildLivroReport({
    openingBalance: profile?.openingBalance ?? null,
    openingBalanceDate: profile?.openingBalanceDate ?? null,
    entries: data.entries,
    from: period.from,
    to: period.to,
  })
  return {
    report,
    truncated: data.truncated,
    businessName: profile?.tradeName || profile?.ownerName || null,
  }
}
