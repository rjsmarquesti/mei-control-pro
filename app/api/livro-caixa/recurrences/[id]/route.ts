export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { audit, authenticate, badRequest, isResponse, isUuid, notFound, readJson, serverError } from '@/lib/livro-caixa/access'
import { materializeRecurrences, recurrenceUpdateSchema, serializeRecurrence } from '@/lib/livro-caixa/recurrences'
import { parseDateOnly, todaySP } from '@/lib/livro-caixa/dates'

type Ctx = { params: { id: string } }

/**
 * Pausar, retomar, cancelar e editar (só vale para os próximos lançamentos).
 * Sem trava de plano de propósito: quem baixou de plano ainda precisa conseguir parar a recorrência.
 */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = await authenticate(req)
  if (isResponse(auth)) return auth
  if (!isUuid(params.id)) return notFound()

  const json = await readJson(req)
  if (!json.ok) return json.res
  const parsed = recurrenceUpdateSchema.safeParse(json.body)
  if (!parsed.success) return badRequest(parsed.error)
  const d = parsed.data
  const raw = (json.body ?? {}) as Record<string, unknown>

  const data: Prisma.RecurrenceUpdateManyMutationInput = {}
  if (d.status !== undefined) data.status = d.status
  if (d.description !== undefined) data.description = d.description
  if (d.category !== undefined) data.category = d.category
  if (d.value !== undefined) data.value = d.value
  if (d.endDate) data.endDate = parseDateOnly(d.endDate)
  else if ('endDate' in raw && (raw.endDate === '' || raw.endDate === null)) data.endDate = null
  for (const f of ['paymentMethod', 'counterparty', 'notes'] as const) {
    if (d[f] !== undefined) data[f] = d[f]
    else if (f in raw && (raw[f] === '' || raw[f] === null)) data[f] = null
  }
  if (Object.keys(data).length === 0) return badRequest('Nenhum campo para atualizar')

  try {
    const before = await prisma.recurrence.findFirst({ where: { id: params.id, userId: auth.userId } })
    if (!before) return notFound()
    if (before.status === 'cancelled') {
      return NextResponse.json({ error: 'Recorrência cancelada não pode ser alterada. Crie uma nova.' }, { status: 409 })
    }
    if (d.endDate && d.endDate < before.startDate.toISOString().slice(0, 10)) {
      return badRequest('A data final é anterior à inicial')
    }

    if (before.status === 'paused' && d.status === 'active') {
      // Retomar gera só daqui pra frente: pula o que venceu durante a pausa (hoje ainda entra).
      const [y, m, day] = todaySP().split('-').map(Number)
      const yesterday = new Date(Date.UTC(y, m - 1, day - 1))
      if (!before.skippedThrough || before.skippedThrough < yesterday) data.skippedThrough = yesterday
    }

    const { count } = await prisma.recurrence.updateMany({ where: { id: params.id, userId: auth.userId }, data })
    if (count === 0) return notFound()
    if (d.status === 'active') await materializeRecurrences({ onlyUserId: auth.userId, onlyId: params.id })

    const after = await prisma.recurrence.findFirstOrThrow({ where: { id: params.id, userId: auth.userId } })
    const generated = await prisma.transaction.count({ where: { userId: auth.userId, recurrenceId: after.id } })
    const out = serializeRecurrence(after, generated)
    await audit(req, auth.userId, 'livro_caixa.recurrence.update', after.id,
      { status: before.status, value: before.value.toFixed(2), endDate: before.endDate },
      { status: out.status, value: out.value, endDate: out.endDate })
    return NextResponse.json(out)
  } catch (err) {
    return serverError('recurrence.update', err)
  }
}
