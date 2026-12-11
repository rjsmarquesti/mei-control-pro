export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { audit, authenticate, badRequest, isResponse, readJson, serverError } from '@/lib/livro-caixa/access'
import { ensureLivroCaixaSetup } from '@/lib/livro-caixa/categories-default'
import { profileUpdateSchema, serializeProfile } from '@/lib/livro-caixa/schemas'
import { parseDateOnly, todaySP } from '@/lib/livro-caixa/dates'

/** O CNPJ vive na conta (editado em Perfil); aqui é só leitura, para não guardar o dado em dois lugares. */
async function withCnpj(userId: string, profile: ReturnType<typeof serializeProfile>) {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { cnpj: true } })
  return { ...profile, cnpj: u?.cnpj ?? null }
}

export async function GET(req: NextRequest) {
  const auth = await authenticate(req)
  if (isResponse(auth)) return auth
  try {
    return NextResponse.json(await withCnpj(auth.userId, serializeProfile(await ensureLivroCaixaSetup(auth.userId))))
  } catch (err) {
    return serverError('profile.get', err)
  }
}

export async function PUT(req: NextRequest) {
  const auth = await authenticate(req)
  if (isResponse(auth)) return auth
  const json = await readJson(req)
  if (!json.ok) return json.res
  const parsed = profileUpdateSchema.safeParse(json.body)
  if (!parsed.success) return badRequest(parsed.error)
  const d = parsed.data

  try {
    const before = await ensureLivroCaixaSetup(auth.userId)
    const limitChanging = d.annualLimit !== undefined && (d.annualLimit ?? null) !== (before.annualLimit ? before.annualLimit.toFixed(2) : null)
    if (limitChanging && d.annualLimit !== null && !(d.limitSource ?? before.limitSource)) {
      const error = 'Informe a fonte do limite anual (ex.: site oficial consultado).'
      return NextResponse.json({ error, details: [{ field: 'limitSource', message: error }] }, { status: 400 })
    }

    const toDate = (v: string | null | undefined) => (v === undefined ? undefined : v === null ? null : parseDateOnly(v))
    const { count } = await prisma.businessProfile.updateMany({
      where: { userId: auth.userId },
      data: {
        tradeName: d.tradeName,
        ownerName: d.ownerName,
        phone: d.phone,
        email: d.email,
        mainActivity: d.mainActivity,
        categoryLabel: d.categoryLabel,
        annualLimit: d.annualLimit,
        limitSource: d.limitSource,
        // ao mudar o limite, registra a data da fonte (hoje em São Paulo) se não vier uma
        limitSourceDate: limitChanging && d.limitSourceDate === undefined ? parseDateOnly(todaySP()) : toDate(d.limitSourceDate),
        openingBalance: d.openingBalance,
        openingBalanceDate: toDate(d.openingBalanceDate),
      },
    })
    if (count === 0) return badRequest('Perfil não encontrado')
    const after = await prisma.businessProfile.findUniqueOrThrow({ where: { userId: auth.userId } })
    await audit(req, auth.userId, 'livro_caixa.profile.update', after.id, serializeProfile(before), serializeProfile(after))
    return NextResponse.json(await withCnpj(auth.userId, serializeProfile(after)))
  } catch (err) {
    return serverError('profile.update', err)
  }
}
