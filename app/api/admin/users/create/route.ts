export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireAdmin } from '@/lib/admin-auth'
import { hashPassword } from '@/lib/auth'

export async function POST(req: NextRequest) {
  const auth = await requireAdmin(req)
  if ('error' in auth) return auth.error

  try {
    const { name, email: rawEmail, password, phone, city, plan = 'free' } = await req.json()
    if (!rawEmail || !password) return NextResponse.json({ error: 'Email e senha obrigatórios' }, { status: 400 })
    if (String(password).length < 8) {
      return NextResponse.json({ error: 'A senha precisa ter no mínimo 8 caracteres' }, { status: 400 })
    }

    const email = String(rawEmail).toLowerCase().trim()
    const existing = await prisma.user.findUnique({ where: { email } })
    if (existing) return NextResponse.json({ error: 'Este email já está cadastrado' }, { status: 409 })

    const passwordHash = await hashPassword(password)
    const expires = plan !== 'free' ? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) : null

    const user = await prisma.user.create({
      data: {
        email, name: name || null, phone: phone || null, city: city || null, passwordHash,
        role: 'user', status: 'active', subscriptionPlan: plan, subscriptionExpiresAt: expires,
        emailConfirmedAt: new Date(),
      },
    })

    await prisma.lead.upsert({
      where: { email },
      create: { name, email, phone, city, status: 'novo', notes: 'Criado pelo admin' },
      update: { name, phone, city, status: 'novo', notes: 'Criado pelo admin', updatedAt: new Date() },
    })

    return NextResponse.json({ ok: true, userId: user.id })
  } catch (err) {
    console.error('[admin/users/create]', err)
    return NextResponse.json({ error: 'Erro ao criar usuário' }, { status: 500 })
  }
}
