export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { audit, authenticate, badRequest, isResponse, notFound, parseBigIntId, readJson, serverError } from '@/lib/livro-caixa/access'
import { entryUpdateSchema, serializeEntry } from '@/lib/livro-caixa/schemas'
import { competenceOf, parseDateOnly } from '@/lib/livro-caixa/dates'

type Ctx = { params: { id: string } }

export async function GET(req: NextRequest, { params }: Ctx) {
  const auth = await authenticate(req)
  if (isResponse(auth)) return auth
  const id = parseBigIntId(params.id)
  if (id === null) return notFound()
  try {
    const row = await prisma.transaction.findFirst({ where: { id, userId: auth.userId } })
    if (!row) return notFound()
    return NextResponse.json(serializeEntry(row))
  } catch (err) {
    return serverError('entry.get', err)
  }
}

export async function PUT(req: NextRequest, { params }: Ctx) {
  const auth = await authenticate(req)
  if (isResponse(auth)) return auth
  const id = parseBigIntId(params.id)
  if (id === null) return notFound()

  const json = await readJson(req)
  if (!json.ok) return json.res
  const parsed = entryUpdateSchema.safeParse(json.body)
  if (!parsed.success) return badRequest(parsed.error)
  const d = parsed.data
  const raw = (json.body ?? {}) as Record<string, unknown>

  const data: Prisma.TransactionUpdateManyMutationInput = {}
  if (d.type !== undefined) data.type = d.type
  if (d.description !== undefined) data.description = d.description
  if (d.category !== undefined) data.category = d.category
  if (d.value !== undefined) data.value = d.value
  if (d.date !== undefined) data.date = parseDateOnly(d.date)
  if (d.status !== undefined) data.status = d.status
  for (const f of ['paymentMethod', 'counterparty', 'documentNumber', 'notes'] as const) {
    if (d[f] !== undefined) data[f] = d[f]
    else if (f in raw && (raw[f] === '' || raw[f] === null)) data[f] = null
  }
  if (d.competence) data.competence = competenceOf(parseDateOnly(d.competence))
  else if ('competence' in raw && (raw.competence === '' || raw.competence === null)) data.competence = null

  if (Object.keys(data).length === 0) return badRequest('Nenhum campo para atualizar')

  try {
    const before = await prisma.transaction.findFirst({ where: { id, userId: auth.userId } })
    if (!before) return notFound()
    const { count } = await prisma.transaction.updateMany({ where: { id, userId: auth.userId }, data })
    if (count === 0) return notFound()
    const after = await prisma.transaction.findFirstOrThrow({ where: { id, userId: auth.userId } })
    const out = serializeEntry(after)
    await audit(req, auth.userId, 'livro_caixa.entry.update', out.id, serializeEntry(before), out)
    return NextResponse.json(out)
  } catch (err) {
    return serverError('entry.update', err)
  }
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = await authenticate(req)
  if (isResponse(auth)) return auth
  const id = parseBigIntId(params.id)
  if (id === null) return notFound()
  if (req.nextUrl.searchParams.get('confirm') !== 'true') {
    return badRequest('Confirmação obrigatória para excluir (confirm=true)')
  }
  try {
    const before = await prisma.transaction.findFirst({ where: { id, userId: auth.userId } })
    if (!before) return notFound()
    const { count } = await prisma.transaction.deleteMany({ where: { id, userId: auth.userId } })
    if (count === 0) return notFound()
    await audit(req, auth.userId, 'livro_caixa.entry.delete', String(id), serializeEntry(before))
    return NextResponse.json({ ok: true })
  } catch (err) {
    return serverError('entry.delete', err)
  }
}
