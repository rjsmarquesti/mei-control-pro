/**
 * Exportação LGPD completa (inclui o Livro Caixa) e CNPJ no perfil da empresa,
 * contra o Postgres DESCARTÁVEL (ver docker-compose.test.yml).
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
    export: await import('../../app/api/lgpd/export/route'),
    profile: await import('../../app/api/livro-caixa/business-profile/route'),
  }
})

beforeEach(async () => {
  if (!URL) return
  for (const t of ['attachments', 'transactions', 'recurrences', 'business_profiles', 'categories', 'consents', 'lgpd_requests', 'audit_logs', 'refresh_tokens', 'users']) {
    await prisma.$executeRawUnsafe(`DELETE FROM "${t}"`)
  }
})

after(async () => { if (URL) await prisma.$disconnect() })

let seq = 0
async function mkUser(tag: string) {
  const u = await prisma.user.create({
    data: {
      email: `${tag}${++seq}-${Date.now()}@teste.com`, passwordHash: 'hash-que-nao-pode-sair', name: `Nome ${tag}`,
      company: `Empresa ${tag}`, cnpj: `00.000.000/000${seq}-00`, activity: `Atividade ${tag}`, meiSince: '2020',
      subscriptionPlan: 'pro',
    },
  })
  const rec = await prisma.recurrence.create({
    data: { userId: u.id, type: 'expense', description: `Aluguel ${tag}`, category: 'Aluguel', value: '500.00', frequency: 'monthly', startDate: new Date('2026-01-05'), counterparty: `Locador ${tag}` },
  })
  await prisma.transaction.create({
    data: {
      userId: u.id, type: 'expense', description: `Pagamento ${tag}`, category: 'Aluguel', value: '500.00', date: new Date('2026-02-05'),
      paymentMethod: 'Pix', counterparty: `Locador ${tag}`, documentNumber: `NF-${tag}`, notes: `Observação ${tag}`,
      competence: new Date('2026-02-01'), recurrenceId: rec.id,
    },
  })
  await prisma.businessProfile.create({ data: { userId: u.id, tradeName: `Fantasia ${tag}`, ownerName: `Dono ${tag}`, openingBalance: '10.00' } })
  await prisma.category.create({ data: { userId: u.id, name: `Categoria ${tag}`, type: 'expense' } })
  return { ...u, token: auth.generateAccessToken({ sub: u.id, role: 'user' }) }
}

function call(handler: (req: NextRequest) => Promise<Response>, method: string, path: string, token?: string | null, body?: unknown) {
  return handler(new NextRequest(`http://localhost${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  }))
}

it('exportação LGPD traz o Livro Caixa inteiro do dono: perfil, recorrências, categorias e campos dos lançamentos', async () => {
  const a = await mkUser('alvo')
  const res = await call(R.export.GET, 'GET', '/api/lgpd/export', a.token)
  assert.equal(res.status, 200)
  const d = await res.json()

  assert.equal(d.profile.company, 'Empresa alvo')
  assert.equal(d.profile.activity, 'Atividade alvo')
  assert.equal(d.profile.meiSince, '2020')
  assert.equal(d.business_profile.tradeName, 'Fantasia alvo')
  assert.equal(d.business_profile.openingBalance, '10')
  assert.equal(d.recurrences.length, 1)
  assert.equal(d.recurrences[0].description, 'Aluguel alvo')
  assert.equal(d.categories.length, 1)
  assert.equal(d.categories[0].name, 'Categoria alvo')
  const t = d.transactions[0]
  assert.equal(t.paymentMethod, 'Pix')
  assert.equal(t.counterparty, 'Locador alvo')
  assert.equal(t.documentNumber, 'NF-alvo')
  assert.equal(t.notes, 'Observação alvo')
  assert.ok(String(t.competence).startsWith('2026-02-01'))
  assert.ok(t.recurrenceId)
  assert.deepEqual(d.attachments, [])
})

it('exportação LGPD não traz nada de outro usuário nem a senha', async () => {
  const a = await mkUser('alvo')
  await mkUser('alheio')
  const raw = await (await call(R.export.GET, 'GET', '/api/lgpd/export', a.token)).text()
  assert.ok(!raw.includes('alheio'), 'vazou dado de outro usuário')
  assert.ok(!raw.includes('hash-que-nao-pode-sair'), 'vazou o hash da senha')
})

it('exportação LGPD exige autenticação', async () => {
  assert.equal((await call(R.export.GET, 'GET', '/api/lgpd/export', null)).status, 401)
})

it('exportação LGPD: erro interno não devolve a mensagem bruta do banco', async () => {
  const fantasma = auth.generateAccessToken({ sub: 'isto-nao-e-uuid', role: 'user' })
  const res = await call(R.export.GET, 'GET', '/api/lgpd/export', fantasma)
  assert.equal(res.status, 500)
  const body = await res.json()
  assert.equal(body.error, 'Erro ao exportar os dados.')
})

it('perfil da empresa devolve o CNPJ da conta, na leitura e depois de salvar', async () => {
  const a = await mkUser('alvo')
  const get = await (await call(R.profile.GET, 'GET', '/api/livro-caixa/business-profile', a.token)).json()
  assert.equal(get.cnpj, a.cnpj)
  const put = await (await call(R.profile.PUT, 'PUT', '/api/livro-caixa/business-profile', a.token, { tradeName: 'Novo' })).json()
  assert.equal(put.tradeName, 'Novo')
  assert.equal(put.cnpj, a.cnpj)
})

it('perfil da empresa não altera o CNPJ: ele só muda pelo Perfil da conta', async () => {
  const a = await mkUser('alvo')
  await call(R.profile.PUT, 'PUT', '/api/livro-caixa/business-profile', a.token, { tradeName: 'Novo', cnpj: '99.999.999/9999-99' })
  const u = await prisma.user.findUniqueOrThrow({ where: { id: a.id } })
  assert.equal(u.cnpj, a.cnpj)
})
