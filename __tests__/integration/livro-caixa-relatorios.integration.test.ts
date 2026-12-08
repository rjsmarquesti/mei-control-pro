/**
 * Relatórios do Livro Caixa contra um Postgres DESCARTÁVEL (ver livro-caixa.integration.test.ts).
 */
import { test, before, beforeEach, after } from 'node:test'
import assert from 'node:assert/strict'
import { NextRequest } from 'next/server'
import { PrismaClient } from '@prisma/client'

const URL = process.env.TEST_DATABASE_URL
const it = URL ? test : test.skip

process.env.JWT_SECRET = 'segredo-somente-para-testes'

let prisma: PrismaClient
let auth: typeof import('../../lib/auth')
let R: Record<string, any>

before(async () => {
  if (!URL) return
  prisma = new PrismaClient({ datasourceUrl: URL })
  ;(globalThis as any).prisma = prisma
  auth = await import('../../lib/auth')
  R = {
    report: await import('../../app/api/livro-caixa/reports/[kind]/route'),
    dashboard: await import('../../app/api/livro-caixa/dashboard/route'),
    profile: await import('../../app/api/livro-caixa/business-profile/route'),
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
async function mkUser(plan = 'pro') {
  const u = await prisma.user.create({ data: { email: `rel${++seq}-${Date.now()}@teste.com`, passwordHash: 'x', subscriptionPlan: plan } })
  return { id: u.id, token: auth.generateAccessToken({ sub: u.id, role: 'user' }) }
}

function get(kind: string, query: string, token?: string | null) {
  const req = new NextRequest(`http://localhost/api/livro-caixa/reports/${kind}${query}`, {
    method: 'GET',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  })
  return R.report.GET(req, { params: { kind } }) as Promise<Response>
}

async function tx(userId: string, over: Record<string, unknown>) {
  return prisma.transaction.create({
    data: { userId, type: 'revenue', description: 'x', category: 'Venda', value: '100.00', date: new Date('2026-02-10T00:00:00.000Z'), status: 'completed', ...over } as any,
  })
}

async function seed(userId: string) {
  await prisma.businessProfile.create({ data: { userId, openingBalance: '1000.00', openingBalanceDate: new Date('2026-01-01T00:00:00.000Z') } })
  await tx(userId, { value: '200.00', date: new Date('2026-01-15T00:00:00.000Z') })
  await tx(userId, { type: 'expense', value: '50.00', category: 'Energia', date: new Date('2026-01-20T00:00:00.000Z') })
  await tx(userId, { value: '300.00', description: 'venda 1', date: new Date('2026-02-03T00:00:00.000Z') })
  await tx(userId, { type: 'expense', value: '120.50', category: 'Energia', description: 'luz', date: new Date('2026-02-10T00:00:00.000Z') })
  await tx(userId, { type: 'expense', value: '80.00', category: 'Aluguel', status: 'pending', date: new Date('2026-02-20T00:00:00.000Z') })
  await tx(userId, { value: '999.00', status: 'cancelled', date: new Date('2026-02-11T00:00:00.000Z') })
}

const KINDS = ['livro', 'receitas', 'despesas-por-categoria', 'resultado-mensal', 'pendentes']

it('toda rota de relatório exige autenticação (401)', async () => {
  for (const kind of KINDS) {
    for (const token of [null, 'lixo.lixo.lixo']) {
      const res = await get(kind, '?month=2026-02', token)
      assert.equal(res.status, 401, `${kind} (token=${token})`)
    }
  }
})

it('o livro caixa na tela é liberado em TODOS os planos (inclusive free)', async () => {
  for (const plan of ['free', 'basic', 'pro', 'premium']) {
    const u = await mkUser(plan)
    const res = await get('livro', '?month=2026-02', u.token)
    assert.equal(res.status, 200, plan)
  }
})

it('livro mensal: saldo anterior, entradas, saídas, saldo final e linhas com saldo corrente', async () => {
  const a = await mkUser()
  await seed(a.id)
  const res = await get('livro', '?month=2026-02', a.token)
  assert.equal(res.status, 200)
  const j = await res.json()
  assert.equal(j.kind, 'livro')
  assert.deepEqual(j.period, { from: '2026-02-01', to: '2026-02-28' })
  assert.deepEqual(j.summary, { previousBalance: '1150.00', revenues: '300.00', expenses: '120.50', netCash: '179.50', finalBalance: '1329.50' })
  assert.deepEqual(j.rows.map((r: any) => [r.description, r.balanceAfter]), [['venda 1', '1450.00'], ['luz', '1329.50']])
  assert.equal(j.truncated, false)
})

it('livro anual cobre janeiro a dezembro', async () => {
  const a = await mkUser()
  await seed(a.id)
  const j = await (await get('livro', '?year=2026', a.token)).json()
  assert.deepEqual(j.period, { from: '2026-01-01', to: '2026-12-31' })
  assert.equal(j.summary.previousBalance, '1000.00')
  assert.equal(j.summary.finalBalance, '1329.50')
})

it('o saldo final do livro bate com o do painel para o mesmo mês', async () => {
  const a = await mkUser()
  await seed(a.id)
  const livro = await (await get('livro', '?month=2026-02', a.token)).json()
  const dash = await (await R.dashboard.GET(new NextRequest('http://localhost/api/livro-caixa/dashboard?month=2026-02', { headers: { Authorization: `Bearer ${a.token}` } }))).json()
  assert.equal(livro.summary.finalBalance, dash.month.finalBalance)
  assert.equal(livro.summary.previousBalance, dash.month.previousBalance)
  assert.equal(livro.summary.revenues, dash.month.revenues)
  assert.equal(livro.summary.expenses, dash.month.expenses)
})

it('despesas por categoria (competência), resultado mensal e pendentes', async () => {
  const a = await mkUser()
  await seed(a.id)

  const cat = await (await get('despesas-por-categoria', '?month=2026-02', a.token)).json()
  assert.deepEqual(cat.items.map((i: any) => [i.category, i.total]), [['Energia', '120.50'], ['Aluguel', '80.00']])
  assert.equal(cat.total, '200.50')

  const mensal = await (await get('resultado-mensal', '?year=2026', a.token)).json()
  assert.equal(mensal.months.length, 12)
  assert.deepEqual(mensal.months[1], { month: '2026-02', revenues: '300.00', expenses: '200.50', result: '99.50' })

  const pend = await (await get('pendentes', '', a.token)).json()
  assert.equal(pend.rows.length, 1)
  assert.equal(pend.rows[0].category, 'Aluguel')
  assert.equal(pend.totals.expenses, '80.00')

  const rec = await (await get('receitas', '?month=2026-02', a.token)).json()
  assert.deepEqual(rec.rows.map((r: any) => r.description), ['venda 1'])
  assert.equal(rec.total, '300.00')
})

it('período inválido ou ausente devolve 400; tipo desconhecido devolve 404', async () => {
  const a = await mkUser()
  for (const q of ['', '?month=2026-13', '?month=2026-02&year=2026', '?from=2026-03-10&to=2026-03-01', '?year=1800', '?month=abc']) {
    const res = await get('livro', q, a.token)
    assert.equal(res.status, 400, q)
  }
  assert.equal((await get('resultado-mensal', '?month=2026-02', a.token)).status, 400) // exige year
  assert.equal((await get('inexistente', '?month=2026-02', a.token)).status, 404)
  assert.equal((await get('../../etc', '?month=2026-02', a.token)).status, 404)
})

it('isolamento: usuário B não enxerga nenhum número do usuário A', async () => {
  const a = await mkUser(), b = await mkUser()
  await seed(a.id)
  for (const kind of KINDS) {
    const q = kind === 'resultado-mensal' ? '?year=2026' : kind === 'pendentes' ? '' : '?month=2026-02'
    const j = await (await get(kind, q, b.token)).json()
    const text = JSON.stringify(j)
    assert.ok(!/120\.50|300\.00|1329\.50|1150\.00|venda 1|luz/.test(text), `${kind} vazou: ${text.slice(0, 200)}`)
  }
})
