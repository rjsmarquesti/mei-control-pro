export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { audit, authenticate, badRequest, isResponse, readJson, requirePlan, serverError } from '@/lib/livro-caixa/access'
import { materializeRecurrences, recurrenceCreateSchema, serializeRecurrence } from '@/lib/livro-caixa/recurrences'
import { parseDateOnly } from '@/lib/livro-caixa/dates'

export async function GET(req: NextRequest) {
  const auth = await authenticate(req)
  if (isResponse(auth)) return auth
  const denied = requirePlan(auth.plan, 'pro')
  if (denied) return denied
  try {
    await materializeRecurrences({ onlyUserId: auth.userId })
    const [rows, counts] = await Promise.all([
      prisma.recurrence.findMany({ where: { userId: auth.userId }, orderBy: { createdAt: 'desc' } }),
      prisma.transaction.groupBy({ by: ['recurrenceId'], where: { userId: auth.userId, recurrenceId: { not: null } }, _count: { _all: true } }),
    ])
    const byId = new Map(counts.map(c => [c.recurrenceId, c._count._all]))
    return NextResponse.json({ items: rows.map(r => serializeRecurrence(r, byId.get(r.id) ?? 0)) })
  } catch (err) {
    return serverError('recurrence.list', err)
  }
}

export async function POST(req: NextRequest) {
  const auth = await authenticate(req)
  if (isResponse(auth)) return auth
  const denied = requirePlan(auth.plan, 'pro')
  if (denied) return denied

  const json = await readJson(req)
  if (!json.ok) return json.res
  const parsed = recurrenceCreateSchema.safeParse(json.body)
  if (!parsed.success) return badRequest(parsed.error)
  const d = parsed.data

  try {
    const created = await prisma.recurrence.create({
      data: {
        userId: auth.userId,
        type: d.type,
        description: d.description,
        category: d.category,
        value: d.value,
        paymentMethod: d.paymentMethod ?? null,
        counterparty: d.counterparty ?? null,
        notes: d.notes ?? null,
        frequency: d.frequency,
        startDate: parseDateOnly(d.startDate),
        endDate: d.endDate ? parseDateOnly(d.endDate) : null,
      },
    })
    await materializeRecurrences({ onlyUserId: auth.userId, onlyId: created.id })
    const generated = await prisma.transaction.count({ where: { userId: auth.userId, recurrenceId: created.id } })
    const out = serializeRecurrence(created, generated)
    await audit(req, auth.userId, 'livro_caixa.recurrence.create', created.id, undefined, {
      frequency: out.frequency, type: out.type, startDate: out.startDate, endDate: out.endDate,
    })
    return NextResponse.json(out, { status: 201 })
  } catch (err) {
    return serverError('recurrence.create', err)
  }
}
