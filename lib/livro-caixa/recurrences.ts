/**
 * Recorrências: validação, serialização e geração (materialização) dos lançamentos.
 * A geração é idempotente: o índice único (recurrenceId, date) impede duplicar,
 * e `missingOccurrences` só devolve o que ainda não existe.
 */
import { z } from 'zod'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { hasAccess, type Plan } from '@/lib/plans'
import { effectivePlan } from '@/lib/effective-plan'
import { entryRowSchema } from './import-export'
import { parseDateOnly, todaySP, toISODate } from './dates'
import { missingOccurrences, type Frequency, type RecurrenceStatus } from './recurrence'

/** Início da recorrência: no máximo 5 anos para trás e 2 para a frente. */
export const MAX_YEARS_BACK = 5
export const MAX_YEARS_AHEAD = 2

function shiftYears(iso: string, years: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const shifted = new Date(Date.UTC(y + years, m - 1, d))
  // 29/02 em ano não bissexto "escorrega" para março: volta para o último dia de fevereiro
  if (shifted.getUTCMonth() !== m - 1) shifted.setUTCDate(0)
  return toISODate(shifted)
}

const s = entryRowSchema.shape
const endDateField = z.preprocess(v => (v === '' ? null : v), s.date.nullable().optional())

export const recurrenceCreateSchema = z.object({
  type: s.type,
  description: s.description,
  value: s.value,
  category: s.category,
  paymentMethod: s.paymentMethod,
  counterparty: s.counterparty,
  notes: s.notes,
  frequency: z.enum(['monthly', 'weekly', 'yearly']),
  startDate: s.date,
  endDate: endDateField,
}).superRefine((v, ctx) => {
  const today = todaySP()
  if (v.startDate < shiftYears(today, -MAX_YEARS_BACK)) {
    ctx.addIssue({ code: 'custom', path: ['startDate'], message: `Data inicial muito antiga (máximo ${MAX_YEARS_BACK} anos)` })
  }
  if (v.startDate > shiftYears(today, MAX_YEARS_AHEAD)) {
    ctx.addIssue({ code: 'custom', path: ['startDate'], message: `Data inicial muito distante (máximo ${MAX_YEARS_AHEAD} anos)` })
  }
  if (v.endDate && v.endDate < v.startDate) {
    ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'A data final é anterior à inicial' })
  }
})

/** Só estes campos podem mudar depois de criada (frequência/início exigem criar outra). */
export const recurrenceUpdateSchema = z.object({
  status: z.enum(['active', 'paused', 'cancelled']).optional(),
  endDate: endDateField,
  description: s.description.optional(),
  value: s.value.optional(),
  category: z.string().trim().min(1).max(80).optional(),
  paymentMethod: s.paymentMethod,
  counterparty: s.counterparty,
  notes: s.notes,
})

type RecurrenceDb = {
  id: string; type: string; description: string; category: string; value: Prisma.Decimal
  paymentMethod: string | null; counterparty: string | null; notes: string | null
  frequency: string; startDate: Date; endDate: Date | null; status: string; createdAt: Date
}

export function serializeRecurrence(r: RecurrenceDb, generatedCount?: number) {
  return {
    id: r.id,
    type: r.type,
    description: r.description,
    category: r.category,
    value: r.value.toFixed(2),
    paymentMethod: r.paymentMethod,
    counterparty: r.counterparty,
    notes: r.notes,
    frequency: r.frequency,
    startDate: toISODate(r.startDate),
    endDate: r.endDate ? toISODate(r.endDate) : null,
    status: r.status,
    createdAt: r.createdAt.toISOString(),
    ...(generatedCount === undefined ? {} : { generatedCount }),
  }
}

/**
 * Gera os lançamentos pendentes que faltam, até hoje (São Paulo).
 * `onlyUserId`: restringe a um usuário; sem ele, processa todos (uso do agendador).
 * Recorrência é recurso Pro+: quem perdeu o plano não gera mais nada.
 */
export async function materializeRecurrences(opts: { onlyUserId?: string; onlyId?: string; today?: string } = {}): Promise<number> {
  const today = opts.today ?? todaySP()
  const recs = await prisma.recurrence.findMany({
    where: {
      status: 'active',
      ...(opts.onlyUserId ? { userId: opts.onlyUserId } : {}),
      ...(opts.onlyId ? { id: opts.onlyId } : {}),
    },
    include: { user: { select: { subscriptionPlan: true, subscriptionExpiresAt: true, isTrial: true, status: true } } },
  })

  const todayDate = parseDateOnly(today)
  let created = 0
  for (const r of recs) {
    if (!hasAccess(effectivePlan(r.user) as Plan, 'pro')) {
      // Sem Pro: marca o período como pulado, para não criar os meses atrasados quando o cliente voltar.
      await prisma.recurrence.updateMany({
        where: { id: r.id, OR: [{ skippedThrough: null }, { skippedThrough: { lt: todayDate } }] },
        data: { skippedThrough: todayDate },
      })
      continue
    }
    const skipThrough = r.skippedThrough ? toISODate(r.skippedThrough) : null
    const existing = await prisma.transaction.findMany({
      where: { recurrenceId: r.id },
      select: { date: true },
    })
    const dates = missingOccurrences({
      frequency: r.frequency as Frequency,
      startDate: toISODate(r.startDate),
      endDate: r.endDate ? toISODate(r.endDate) : null,
      status: r.status as RecurrenceStatus,
      upTo: today,
      existing: existing.map(e => toISODate(e.date)),
    }).filter(d => !skipThrough || d > skipThrough)
    if (dates.length === 0) continue
    const { count } = await prisma.transaction.createMany({
      data: dates.map(d => ({
        userId: r.userId,
        recurrenceId: r.id,
        type: r.type,
        description: r.description,
        category: r.category,
        value: r.value,
        date: parseDateOnly(d),
        status: 'pending',
        paymentMethod: r.paymentMethod,
        counterparty: r.counterparty,
        notes: r.notes,
      })),
      skipDuplicates: true,
    })
    created += count
  }
  return created
}
