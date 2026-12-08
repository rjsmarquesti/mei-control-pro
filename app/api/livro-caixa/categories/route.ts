export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { audit, authenticate, badRequest, isResponse, readJson, serverError } from '@/lib/livro-caixa/access'
import { ensureLivroCaixaSetup } from '@/lib/livro-caixa/categories-default'
import { categoryCreateSchema, serializeCategory } from '@/lib/livro-caixa/schemas'

export async function GET(req: NextRequest) {
  const auth = await authenticate(req)
  if (isResponse(auth)) return auth
  try {
    await ensureLivroCaixaSetup(auth.userId)
    const includeArchived = req.nextUrl.searchParams.get('archived') === '1'
    const rows = await prisma.category.findMany({
      where: { userId: auth.userId, ...(includeArchived ? {} : { archivedAt: null }) },
      orderBy: [{ type: 'asc' }, { name: 'asc' }],
    })
    return NextResponse.json({ items: rows.map(serializeCategory) })
  } catch (err) {
    return serverError('categories.list', err)
  }
}

export async function POST(req: NextRequest) {
  const auth = await authenticate(req)
  if (isResponse(auth)) return auth
  const json = await readJson(req)
  if (!json.ok) return json.res
  const parsed = categoryCreateSchema.safeParse(json.body)
  if (!parsed.success) return badRequest(parsed.error)
  const d = parsed.data

  try {
    const dup = await prisma.category.findFirst({
      where: { userId: auth.userId, type: d.type, name: { equals: d.name, mode: 'insensitive' } },
    })
    if (dup) {
      return NextResponse.json({ error: 'Já existe uma categoria com esse nome (ela pode estar arquivada).' }, { status: 409 })
    }
    const created = await prisma.category.create({
      data: { userId: auth.userId, name: d.name, type: d.type, ...(d.color && { color: d.color }) },
    })
    await audit(req, auth.userId, 'livro_caixa.category.create', created.id, undefined, serializeCategory(created))
    return NextResponse.json(serializeCategory(created), { status: 201 })
  } catch (err) {
    return serverError('categories.create', err)
  }
}
