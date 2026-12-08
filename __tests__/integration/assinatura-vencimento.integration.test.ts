/**
 * Plano pago vencido e estorno, contra o Postgres DESCARTÁVEL (ver livro-caixa.integration.test.ts).
 */
import { test, before, beforeEach, after } from 'node:test'
import assert from 'node:assert/strict'
import { NextRequest } from 'next/server'
import { PrismaClient } from '@prisma/client'

const URL = process.env.TEST_DATABASE_URL
const it = URL ? test : test.skip

process.env.JWT_SECRET = 'segredo-somente-para-testes'

const DAY = 86_400_000
const daysFromNow = (d: number) => new Date(Date.now() + d * DAY)

let prisma: PrismaClient
let auth: typeof import('../../lib/auth')
let payments: typeof import('../../lib/payments')
let R: Record<string, any>

before(async () => {
  if (!URL) return
  prisma = new PrismaClient({ datasourceUrl: URL })
  ;(globalThis as any).prisma = prisma
  auth = await import('../../lib/auth')
  payments = await import('../../lib/payments')
  R = {
    mePlan: await import('../../app/api/me/plan/route'),
    recurrences: await import('../../app/api/livro-caixa/recurrences/route'),
    transactions: await import('../../app/api/transactions/route'),
  }
})

beforeEach(async () => {
  if (!URL) return
  for (const t of ['attachments', 'transactions', 'recurrences', 'business_profiles', 'categories', 'audit_logs', 'refresh_tokens', 'users']) {
    await prisma.$executeRawUnsafe(`DELETE FROM "${t}"`)
  }
})

after(async () => { if (URL) await prisma.$disconnect() })

let seq = 0
async function mkUser(data: Record<string, unknown>) {
  const u = await prisma.user.create({ data: { email: `v${++seq}-${Date.now()}@teste.com`, passwordHash: 'x', ...data } })
  return { id: u.id, token: auth.generateAccessToken({ sub: u.id, role: 'user' }) }
}

function call(handler: (req: NextRequest) => Promise<Response>, method: string, path: string, token: string, body?: unknown) {
  return handler(new NextRequest(`http://localhost${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  }))
}

// ───────────────────────── plano vencido ─────────────────────────

it('/api/me/plan devolve free para plano pago vencido além da tolerância', async () => {
  const vencido = await mkUser({ subscriptionPlan: 'pro', subscriptionExpiresAt: daysFromNow(-10) })
  const tolerancia = await mkUser({ subscriptionPlan: 'pro', subscriptionExpiresAt: daysFromNow(-1) })
  const semData = await mkUser({ subscriptionPlan: 'premium', subscriptionExpiresAt: null })

  assert.equal((await (await call(R.mePlan.POST, 'POST', '/api/me/plan', vencido.token)).json()).plan, 'free')
  assert.equal((await (await call(R.mePlan.POST, 'POST', '/api/me/plan', tolerancia.token)).json()).plan, 'pro')
  assert.equal((await (await call(R.mePlan.POST, 'POST', '/api/me/plan', semData.token)).json()).plan, 'premium')
})

it('/api/me/plan mantém o comportamento do teste grátis vencido', async () => {
  const trial = await mkUser({ subscriptionPlan: 'premium', subscriptionExpiresAt: daysFromNow(-1), isTrial: true })
  const json = await (await call(R.mePlan.POST, 'POST', '/api/me/plan', trial.token)).json()
  assert.equal(json.plan, 'free')
  assert.equal(json.status, 'trial_expired')
})

it('recurso Pro+ do Livro Caixa é negado (403) para Pro vencido e liberado para Pro em dia', async () => {
  const vencido = await mkUser({ subscriptionPlan: 'pro', subscriptionExpiresAt: daysFromNow(-10) })
  const emDia = await mkUser({ subscriptionPlan: 'pro', subscriptionExpiresAt: daysFromNow(10) })
  const r1 = await call(R.recurrences.GET, 'GET', '/api/livro-caixa/recurrences', vencido.token)
  assert.equal(r1.status, 403)
  assert.equal((await r1.json()).code, 'PLAN_REQUIRED')
  assert.equal((await call(R.recurrences.GET, 'GET', '/api/livro-caixa/recurrences', emDia.token)).status, 200)
})

it('limite mensal do plano free vale para plano pago vencido', async () => {
  const vencido = await mkUser({ subscriptionPlan: 'basic', subscriptionExpiresAt: daysFromNow(-30) })
  const now = new Date()
  await prisma.transaction.createMany({
    data: Array.from({ length: 100 }, (_, i) => ({
      userId: vencido.id, type: 'revenue', description: `r${i}`, category: 'Vendas', value: '1.00',
      date: new Date(Date.UTC(now.getFullYear(), now.getMonth(), 1)), status: 'completed',
    })),
  })
  const res = await call(R.transactions.POST, 'POST', '/api/transactions', vencido.token, {
    type: 'revenue', description: 'extra', category: 'Vendas', value: 1, date: new Date().toISOString().slice(0, 10),
  })
  assert.equal(res.status, 403)
})

// ───────────────────────── estorno / chargeback ─────────────────────────

async function approved(userId: string, paymentId: string, createdAt: Date) {
  await prisma.auditLog.create({ data: { userId, action: 'payment_approved', entityType: 'subscription', entityId: paymentId, createdAt } })
}

it('estorno do pagamento que liberou o plano atual rebaixa para free e registra auditoria', async () => {
  const u = await mkUser({ subscriptionPlan: 'pro', subscriptionExpiresAt: daysFromNow(25) })
  await approved(u.id, '111', daysFromNow(-5))
  for (const status of ['refunded', 'charged_back']) {
    await prisma.user.update({ where: { id: u.id }, data: { subscriptionPlan: 'pro', subscriptionExpiresAt: daysFromNow(25) } })
    const r = await payments.applyPaymentReversal({ id: 111, status, external_reference: `${u.id}|pro` })
    assert.equal(r, 'downgraded', status)
    const db = await prisma.user.findUniqueOrThrow({ where: { id: u.id } })
    assert.equal(db.subscriptionPlan, 'free')
    assert.equal(db.subscriptionExpiresAt, null)
  }
  assert.equal(await prisma.auditLog.count({ where: { userId: u.id, action: 'payment_reversed' } }), 2)
})

it('estorno de pagamento antigo não derruba a renovação mais recente', async () => {
  const u = await mkUser({ subscriptionPlan: 'pro', subscriptionExpiresAt: daysFromNow(25) })
  await approved(u.id, '111', daysFromNow(-40))
  await approved(u.id, '222', daysFromNow(-5))
  const r = await payments.applyPaymentReversal({ id: 111, status: 'refunded', external_reference: `${u.id}|pro` })
  assert.equal(r, 'ignored_old_payment')
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).subscriptionPlan, 'pro')
  assert.equal(await prisma.auditLog.count({ where: { userId: u.id, action: 'payment_reversed' } }), 1)
})

it('estorno sem registro de aprovação anterior também rebaixa (único pagamento conhecido)', async () => {
  const u = await mkUser({ subscriptionPlan: 'basic', subscriptionExpiresAt: daysFromNow(25) })
  assert.equal(await payments.applyPaymentReversal({ id: 9, status: 'refunded', external_reference: `${u.id}|basic` }), 'downgraded')
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).subscriptionPlan, 'free')
})

it('referência inválida ou usuário inexistente não altera nada', async () => {
  const u = await mkUser({ subscriptionPlan: 'pro', subscriptionExpiresAt: daysFromNow(25) })
  for (const ref of ['', 'lixo', '|pro', '00000000-0000-0000-0000-000000000000|pro', null]) {
    assert.equal(await payments.applyPaymentReversal({ id: 1, status: 'refunded', external_reference: ref }), 'invalid_reference', String(ref))
  }
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).subscriptionPlan, 'pro')
})
