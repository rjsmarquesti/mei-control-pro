export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { audit, authenticate, badRequest, isResponse, isUuid, notFound, readJson, serverError } from '@/lib/livro-caixa/access'
import { categoryUpdateSchema, serializeCategory as view } from '@/lib/livro-caixa/schemas'

/**
 * Renomear ou arquivar NÃO altera lançamentos antigos: eles guardam o nome como foi
 * registrado. Não há exclusão — só arquivamento.
 */
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await authenticate(req)
  if (isResponse(auth)) return auth
  if (!isUuid(params.id)) return notFound()

  const json = await readJson(req)
  if (!json.ok) return json.res
  const parsed = categoryUpdateSchema.safeParse(json.body)
  if (!parsed.success) return badRequest(parsed.error)
  const d = parsed.data
  if (d.name === undefined && d.archived === undefined && d.color === undefined) return badRequest('Nenhum campo para atualizar')

  try {
    const before = await prisma.category.findFirst({ where: { id: params.id, userId: auth.userId } })
    if (!before) return notFound()

    if (d.name !== undefined) {
      const dup = await prisma.category.findFirst({
        where: { userId: auth.userId, type: before.type, id: { not: before.id }, name: { equals: d.name, mode: 'insensitive' } },
      })
      if (dup) return NextResponse.json({ error: 'Já existe uma categoria com esse nome.' }, { status: 409 })
    }

    const { count } = await prisma.category.updateMany({
      where: { id: params.id, userId: auth.userId },
      data: {
        ...(d.name !== undefined && { name: d.name }),
        ...(d.color !== undefined && { color: d.color }),
        ...(d.archived !== undefined && { archivedAt: d.archived ? new Date() : null }),
      },
    })
    if (count === 0) return notFound()
    const after = await prisma.category.findFirstOrThrow({ where: { id: params.id, userId: auth.userId } })
    await audit(req, auth.userId, 'livro_caixa.category.update', after.id, view(before), view(after))
    return NextResponse.json(view(after))
  } catch (err) {
    return serverError('category.update', err)
  }
}
