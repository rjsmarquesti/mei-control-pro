export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { audit, authenticate, badRequest, FREE_MONTHLY_LIMIT, isResponse, monthStartSP, readJson, serverError } from '@/lib/livro-caixa/access'
import { entryCreateSchema, listQuerySchema, serializeEntry } from '@/lib/livro-caixa/schemas'
import { competenceOf, parseDateOnly } from '@/lib/livro-caixa/dates'

const ORDER: Record<string, Prisma.TransactionOrderByWithRelationInput[]> = {
  date_desc: [{ date: 'desc' }, { id: 'desc' }],
  date_asc: [{ date: 'asc' }, { id: 'asc' }],
  value_desc: [{ value: 'desc' }, { id: 'desc' }],
  value_asc: [{ value: 'asc' }, { id: 'asc' }],
}

export async function GET(req: NextRequest) {
  const auth = await authenticate(req)
  if (isResponse(auth)) return auth

  const q = listQuerySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams))
  if (!q.success) return badRequest(q.error)
  const f = q.data

  try {
    const where: Prisma.TransactionWhereInput = { userId: auth.userId }
    if (f.from || f.to) where.date = { ...(f.from && { gte: parseDateOnly(f.from) }), ...(f.to && { lte: parseDateOnly(f.to) }) }
    if (f.type) where.type = f.type
    if (f.status) where.status = f.status
    if (f.category) where.category = f.category
    if (f.paymentMethod) where.paymentMethod = { equals: f.paymentMethod, mode: 'insensitive' }
    if (f.counterparty) where.counterparty = { contains: f.counterparty, mode: 'insensitive' }
    if (f.q) where.description = { contains: f.q, mode: 'insensitive' }

    const [total, rows] = await prisma.$transaction([
      prisma.transaction.count({ where }),
      prisma.transaction.findMany({ where, orderBy: ORDER[f.sort], skip: (f.page - 1) * f.pageSize, take: f.pageSize }),
    ])
    return NextResponse.json({ items: rows.map(serializeEntry), total, page: f.page, pageSize: f.pageSize })
  } catch (err) {
    return serverError('entries.list', err)
  }
}

export async function POST(req: NextRequest) {
  const auth = await authenticate(req)
  if (isResponse(auth)) return auth

  const json = await readJson(req)
  if (!json.ok) return json.res
  const parsed = entryCreateSchema.safeParse(json.body)
  if (!parsed.success) return badRequest(parsed.error)
  const d = parsed.data

  try {
    const result = await prisma.$transaction(async tx => {
      if (auth.plan === 'free') {
        const used = await tx.transaction.count({ where: { userId: auth.userId, createdAt: { gte: monthStartSP() } } })
        if (used >= FREE_MONTHLY_LIMIT) return null
      }
      return tx.transaction.create({
        data: {
          userId: auth.userId, // sempre do token
          type: d.type,
          description: d.description,
          category: d.category,
          value: d.value,
          date: parseDateOnly(d.date),
          status: d.status,
          paymentMethod: d.paymentMethod ?? null,
          counterparty: d.counterparty ?? null,
          documentNumber: d.documentNumber ?? null,
          notes: d.notes ?? null,
          competence: d.competence ? competenceOf(parseDateOnly(d.competence)) : null,
        },
      })
    })
    if (!result) {
      return NextResponse.json(
        { error: `Limite de ${FREE_MONTHLY_LIMIT} lançamentos por mês atingido. Faça upgrade para continuar.`, code: 'FREE_LIMIT' },
        { status: 403 },
      )
    }
    const out = serializeEntry(result)
    await audit(req, auth.userId, 'livro_caixa.entry.create', out.id, undefined, out)
    return NextResponse.json(out, { status: 201 })
  } catch (err) {
    return serverError('entries.create', err)
  }
}
