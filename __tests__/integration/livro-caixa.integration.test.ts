/**
 * Testes de integração do Livro Caixa contra um Postgres DESCARTÁVEL.
 *   docker compose -f docker-compose.test.yml up -d
 *   TEST_DATABASE_URL=postgresql://test:test@127.0.0.1:55440/integ npm run test:integration
 * Sem TEST_DATABASE_URL os testes são pulados (não quebram o `npm test`).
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
    entries: await import('../../app/api/livro-caixa/entries/route'),
    entry: await import('../../app/api/livro-caixa/entries/[id]/route'),
    categories: await import('../../app/api/livro-caixa/categories/route'),
    category: await import('../../app/api/livro-caixa/categories/[id]/route'),
    profile: await import('../../app/api/livro-caixa/business-profile/route'),
    dashboard: await import('../../app/api/livro-caixa/dashboard/route'),
    legacy: await import('../../app/api/transactions/route'),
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
  const u = await prisma.user.create({ data: { email: `u${++seq}-${Date.now()}@teste.com`, passwordHash: 'x', subscriptionPlan: plan } })
  return { id: u.id, token: auth.generateAccessToken({ sub: u.id, role: 'user' }) }
}

function call(handler: (req: NextRequest, ctx?: any) => Promise<Response>, method: string, path: string, token?: string | null, body?: unknown, params?: Record<string, string>) {
  const req = new NextRequest(`http://localhost${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return handler(req, params ? { params } : undefined)
}

const entry = (over: Record<string, unknown> = {}) => ({
  type: 'revenue', description: 'Venda balcão', value: '100.00', date: '2026-01-10', category: 'Venda de produtos', status: 'completed', ...over,
})

// ───────────────────────── autenticação ─────────────────────────

it('toda rota exige autenticação (401 sem token e com token inválido)', async () => {
  const cases: [string, string, any, any?][] = [
    ['GET', '/api/livro-caixa/entries', R.entries.GET],
    ['POST', '/api/livro-caixa/entries', R.entries.POST, entry()],
    ['GET', '/api/livro-caixa/entries/1', R.entry.GET, undefined],
    ['PUT', '/api/livro-caixa/entries/1', R.entry.PUT, entry()],
    ['DELETE', '/api/livro-caixa/entries/1?confirm=true', R.entry.DELETE],
    ['GET', '/api/livro-caixa/categories', R.categories.GET],
    ['POST', '/api/livro-caixa/categories', R.categories.POST, { name: 'x', type: 'expense' }],
    ['PATCH', '/api/livro-caixa/categories/abc', R.category.PATCH, { name: 'y' }],
    ['GET', '/api/livro-caixa/business-profile', R.profile.GET],
    ['PUT', '/api/livro-caixa/business-profile', R.profile.PUT, { tradeName: 'x' }],
    ['GET', '/api/livro-caixa/dashboard', R.dashboard.GET],
  ]
  for (const [method, path, handler, body] of cases) {
    for (const token of [null, 'lixo.lixo.lixo']) {
      const res = await call(handler, method, path, token, body, { id: '1' })
      assert.equal(res.status, 401, `${method} ${path} (token=${token}) deveria dar 401`)
    }
  }
})

// ───────────────────────── lançamentos: criação ─────────────────────────

it('POST cria lançamento do dono do token e ignora userId/id/importKey/recurrenceId do corpo', async () => {
  const a = await mkUser(), b = await mkUser()
  const res = await call(R.entries.POST, 'POST', '/api/livro-caixa/entries', a.token,
    entry({ userId: b.id, id: 999, importKey: 'forjada', recurrenceId: '00000000-0000-0000-0000-000000000000', paymentMethod: 'pix', counterparty: 'Cliente X', documentNumber: 'NF-1', notes: 'obs', competence: '2026-01-01' }))
  assert.equal(res.status, 201)
  const json = await res.json()
  assert.equal(json.value, '100.00')
  assert.equal(json.date, '2026-01-10')
  const row = await prisma.transaction.findFirstOrThrow({ where: { id: BigInt(json.id) } })
  assert.equal(row.userId, a.id)
  assert.equal(row.importKey, null)
  assert.equal(row.recurrenceId, null)
  assert.equal(row.paymentMethod, 'pix')
  assert.equal(await prisma.transaction.count({ where: { userId: b.id } }), 0)
})

it('POST valida no servidor e não grava nada quando inválido', async () => {
  const a = await mkUser()
  const ruins = [
    entry({ value: '-5' }), entry({ value: '10,999' }), entry({ value: 'abc' }), entry({ value: 0 }),
    entry({ date: '2026-02-30' }), entry({ date: '10/01/2026' }), entry({ description: '' }), entry({ description: 'x'.repeat(201) }),
    entry({ type: 'transfer' }), entry({ status: 'hacked' }), entry({ competence: '2026-13-01' }),
  ]
  for (const body of ruins) {
    const res = await call(R.entries.POST, 'POST', '/api/livro-caixa/entries', a.token, body)
    assert.equal(res.status, 400, `deveria rejeitar ${JSON.stringify(body)}`)
  }
  assert.equal(await prisma.transaction.count(), 0)
})

it('plano free: barra o 101º lançamento do mês; pro não tem esse limite', async () => {
  const free = await mkUser('free'), pro = await mkUser('pro')
  for (const u of [free, pro]) {
    await prisma.transaction.createMany({ data: Array.from({ length: 100 }, (_, i) => ({ userId: u.id, type: 'revenue', description: `x${i}`, category: 'c', value: 1, date: new Date('2026-01-10') })) })
  }
  const r1 = await call(R.entries.POST, 'POST', '/api/livro-caixa/entries', free.token, entry())
  assert.equal(r1.status, 403)
  assert.equal((await r1.json()).code, 'FREE_LIMIT')
  const r2 = await call(R.entries.POST, 'POST', '/api/livro-caixa/entries', pro.token, entry())
  assert.equal(r2.status, 201)
})

// ───────────────────────── isolamento entre usuários ─────────────────────────

it('usuário A não lê, edita nem apaga lançamento de B (404) e nada muda no banco', async () => {
  const a = await mkUser(), b = await mkUser()
  const created = await (await call(R.entries.POST, 'POST', '/api/livro-caixa/entries', b.token, entry())).json()
  const id = created.id

  assert.equal((await call(R.entry.GET, 'GET', `/api/livro-caixa/entries/${id}`, a.token, undefined, { id })).status, 404)
  assert.equal((await call(R.entry.PUT, 'PUT', `/api/livro-caixa/entries/${id}`, a.token, entry({ description: 'invadido' }), { id })).status, 404)
  assert.equal((await call(R.entry.DELETE, 'DELETE', `/api/livro-caixa/entries/${id}?confirm=true`, a.token, undefined, { id })).status, 404)

  const row = await prisma.transaction.findFirstOrThrow({ where: { id: BigInt(id) } })
  assert.equal(row.description, 'Venda balcão')
  assert.equal(row.userId, b.id)
})

it('GET lista só os lançamentos do dono, com filtros e paginação', async () => {
  const a = await mkUser(), b = await mkUser()
  const mk = (u: { token: string }, over: Record<string, unknown>) => call(R.entries.POST, 'POST', '/api/livro-caixa/entries', u.token, entry(over))
  await mk(a, { description: 'Corte de cabelo', date: '2026-01-05', paymentMethod: 'pix', counterparty: 'Maria' })
  await mk(a, { description: 'Aluguel', type: 'expense', category: 'Aluguel', date: '2026-02-05', status: 'pending', counterparty: 'Imobiliária' })
  await mk(a, { description: 'Escova', date: '2026-02-20' })
  await mk(b, { description: 'Segredo do B' })

  const list = async (qs: string) => (await (await call(R.entries.GET, 'GET', `/api/livro-caixa/entries${qs}`, a.token)).json())
  assert.equal((await list('')).total, 3)
  assert.ok(!JSON.stringify(await list('')).includes('Segredo do B'))
  assert.equal((await list('?type=expense')).total, 1)
  assert.equal((await list('?status=pending')).total, 1)
  assert.equal((await list('?category=Aluguel')).total, 1)
  assert.equal((await list('?from=2026-02-01&to=2026-02-28')).total, 2)
  assert.equal((await list('?q=corte')).total, 1)
  assert.equal((await list('?paymentMethod=pix')).total, 1)
  assert.equal((await list('?counterparty=imob')).total, 1)
  const page = await list('?pageSize=2&page=2')
  assert.equal(page.items.length, 1)
  assert.equal(page.total, 3)
  assert.equal((await call(R.entries.GET, 'GET', '/api/livro-caixa/entries?type=;DROP TABLE users', a.token)).status, 400)
})

// ───────────────────────── edição e exclusão ─────────────────────────

it('PUT altera só o que foi enviado, protege campos internos e audita antes/depois', async () => {
  const a = await mkUser(), b = await mkUser()
  const created = await (await call(R.entries.POST, 'POST', '/api/livro-caixa/entries', a.token, entry({ status: 'pending', notes: 'original' }))).json()
  const id = created.id
  const res = await call(R.entry.PUT, 'PUT', `/api/livro-caixa/entries/${id}`, a.token, { status: 'completed', userId: b.id, importKey: 'x' }, { id })
  assert.equal(res.status, 200)
  const row = await prisma.transaction.findFirstOrThrow({ where: { id: BigInt(id) } })
  assert.equal(row.status, 'completed')
  assert.equal(row.description, 'Venda balcão')
  assert.equal(row.notes, 'original')
  assert.equal(row.userId, a.id)
  assert.equal(row.importKey, null)
  assert.ok(row.updatedAt)
  const log = await prisma.auditLog.findFirstOrThrow({ where: { userId: a.id, action: 'livro_caixa.entry.update' } })
  assert.equal((log.beforeData as any).status, 'pending')
  assert.equal((log.afterData as any).status, 'completed')
})

it('PUT parcial não aplica valores padrão aos campos omitidos (categoria/status ficam como estavam)', async () => {
  const a = await mkUser()
  const created = await (await call(R.entries.POST, 'POST', '/api/livro-caixa/entries', a.token, entry({ category: 'Prestação de serviços', status: 'pending' }))).json()
  const res = await call(R.entry.PUT, 'PUT', `/api/livro-caixa/entries/${created.id}`, a.token, { value: '250,00' }, { id: created.id })
  assert.equal(res.status, 200)
  const row = await prisma.transaction.findFirstOrThrow({ where: { id: BigInt(created.id) } })
  assert.equal(row.value.toFixed(2), '250.00')
  assert.equal(row.category, 'Prestação de serviços')
  assert.equal(row.status, 'pending')
})

it('DELETE exige confirmação explícita e registra o lançamento apagado na auditoria', async () => {
  const a = await mkUser()
  const created = await (await call(R.entries.POST, 'POST', '/api/livro-caixa/entries', a.token, entry())).json()
  const id = created.id
  assert.equal((await call(R.entry.DELETE, 'DELETE', `/api/livro-caixa/entries/${id}`, a.token, undefined, { id })).status, 400)
  assert.equal(await prisma.transaction.count(), 1)
  assert.equal((await call(R.entry.DELETE, 'DELETE', `/api/livro-caixa/entries/${id}?confirm=true`, a.token, undefined, { id })).status, 200)
  assert.equal(await prisma.transaction.count(), 0)
  const log = await prisma.auditLog.findFirstOrThrow({ where: { userId: a.id, action: 'livro_caixa.entry.delete' } })
  assert.equal((log.beforeData as any).description, 'Venda balcão')
})

it('id inválido na URL devolve 404/400 sem estourar 500', async () => {
  const a = await mkUser()
  for (const id of ['abc', '1e999', '-1', '99999999999999999999999']) {
    const res = await call(R.entry.GET, 'GET', `/api/livro-caixa/entries/${id}`, a.token, undefined, { id })
    assert.ok([400, 404].includes(res.status), `id=${id} → ${res.status}`)
  }
})

// ───────────────────────── fonte única com o Sismei atual ─────────────────────────

it('lançamento do livro aparece na rota antiga e vice-versa (mesma tabela)', async () => {
  const a = await mkUser()
  await call(R.entries.POST, 'POST', '/api/livro-caixa/entries', a.token, entry({ description: 'do livro' }))
  const old = await call(R.legacy.POST, 'POST', '/api/transactions', a.token, { type: 'expense', description: 'da rota antiga', value: 20, category: 'Outros', date: '2026-01-11' })
  assert.equal(old.status, 200)
  const legacyList = await (await call(R.legacy.GET, 'GET', '/api/transactions', a.token)).json()
  assert.deepEqual(legacyList.map((t: any) => t.description).sort(), ['da rota antiga', 'do livro'])
  const livro = await (await call(R.entries.GET, 'GET', '/api/livro-caixa/entries', a.token)).json()
  assert.equal(livro.total, 2)
})

// ───────────────────────── categorias ─────────────────────────

it('categorias padrão são criadas uma única vez e arquivar não mexe nos lançamentos antigos', async () => {
  const a = await mkUser(), b = await mkUser()
  const first = await (await call(R.categories.GET, 'GET', '/api/livro-caixa/categories', a.token)).json()
  assert.equal(first.items.filter((c: any) => c.type === 'revenue').length, 3)
  assert.equal(first.items.filter((c: any) => c.type === 'expense').length, 13)
  await call(R.categories.GET, 'GET', '/api/livro-caixa/categories', a.token)
  assert.equal(await prisma.category.count({ where: { userId: a.id } }), 16)

  await call(R.entries.POST, 'POST', '/api/livro-caixa/entries', a.token, entry({ type: 'expense', category: 'Aluguel' }))
  const aluguel = first.items.find((c: any) => c.name === 'Aluguel')
  const arq = await call(R.category.PATCH, 'PATCH', `/api/livro-caixa/categories/${aluguel.id}`, a.token, { archived: true }, { id: aluguel.id })
  assert.equal(arq.status, 200)
  const ativos = await (await call(R.categories.GET, 'GET', '/api/livro-caixa/categories', a.token)).json()
  assert.ok(!ativos.items.some((c: any) => c.name === 'Aluguel'))
  assert.equal((await prisma.transaction.findFirstOrThrow({ where: { userId: a.id } })).category, 'Aluguel')

  assert.equal((await call(R.category.PATCH, 'PATCH', `/api/livro-caixa/categories/${aluguel.id}`, b.token, { archived: false }, { id: aluguel.id })).status, 404)
  assert.ok((await prisma.category.findFirstOrThrow({ where: { id: aluguel.id } })).archivedAt)
})

it('categoria personalizada: cria, renomeia sem alterar lançamentos antigos e barra nome repetido', async () => {
  const a = await mkUser()
  const c = await (await call(R.categories.POST, 'POST', '/api/livro-caixa/categories', a.token, { name: 'Feira', type: 'revenue', userId: 'x' })).json()
  assert.ok(c.id)
  assert.equal((await call(R.categories.POST, 'POST', '/api/livro-caixa/categories', a.token, { name: 'feira', type: 'revenue' })).status, 409)
  await call(R.entries.POST, 'POST', '/api/livro-caixa/entries', a.token, entry({ category: 'Feira' }))
  assert.equal((await call(R.category.PATCH, 'PATCH', `/api/livro-caixa/categories/${c.id}`, a.token, { name: 'Feira livre' }, { id: c.id })).status, 200)
  assert.equal((await prisma.transaction.findFirstOrThrow({ where: { userId: a.id } })).category, 'Feira')
})

it('rota antiga /api/categories continua listando, mas esconde as arquivadas', async () => {
  const a = await mkUser()
  const legacy = await import('../../app/api/categories/route')
  await prisma.category.createMany({ data: [{ userId: a.id, name: 'Ativa', type: 'expense' }, { userId: a.id, name: 'Velha', type: 'expense', archivedAt: new Date() }] })
  const list = await (await call(legacy.GET, 'GET', '/api/categories', a.token)).json()
  assert.deepEqual(list.map((c: any) => c.name), ['Ativa'])
})

// ───────────────────────── dados da empresa ─────────────────────────

it('perfil da empresa: criado sob demanda, isolado por usuário, sem mass assignment', async () => {
  const a = await mkUser(), b = await mkUser()
  const g = await (await call(R.profile.GET, 'GET', '/api/livro-caixa/business-profile', a.token)).json()
  assert.equal(g.openingBalance, '0.00')
  const res = await call(R.profile.PUT, 'PUT', '/api/livro-caixa/business-profile', a.token,
    { tradeName: 'Studio da Ana', ownerName: 'Ana', annualLimit: '81000', limitSource: 'Portal do Empreendedor', openingBalance: '250.00', openingBalanceDate: '2026-01-01', userId: b.id, id: 'forjado' })
  assert.equal(res.status, 200)
  const p = await prisma.businessProfile.findFirstOrThrow({ where: { userId: a.id } })
  assert.equal(p.tradeName, 'Studio da Ana')
  assert.equal(p.annualLimit?.toFixed(2), '81000.00')
  assert.ok(p.limitSourceDate, 'ao definir o limite, grava a data de atualização da fonte')
  assert.equal(await prisma.businessProfile.count({ where: { userId: b.id } }), 0)
  assert.equal((await call(R.profile.PUT, 'PUT', '/api/livro-caixa/business-profile', a.token, { annualLimit: '-1' })).status, 400)
  assert.equal((await call(R.profile.PUT, 'PUT', '/api/livro-caixa/business-profile', a.token, { email: 'nao-e-email' })).status, 400)
})

it('perfil da empresa: mudar o limite sem fonte devolve 400 apontando o campo limitSource', async () => {
  const a = await mkUser()
  const res = await call(R.profile.PUT, 'PUT', '/api/livro-caixa/business-profile', a.token, { annualLimit: '2000' })
  assert.equal(res.status, 400)
  const body = await res.json()
  assert.equal(body.error, 'Informe a fonte do limite anual (ex.: site oficial consultado).')
  assert.deepEqual(body.details, [{ field: 'limitSource', message: body.error }])
  const p = await prisma.businessProfile.findFirstOrThrow({ where: { userId: a.id } })
  assert.equal(p.annualLimit, null, 'nada é gravado quando falta a fonte')
})

// ───────────────────────── dashboard ─────────────────────────

it('dashboard: saldo anterior/final, pendentes, limite anual e isolamento', async () => {
  const a = await mkUser(), b = await mkUser()
  await call(R.profile.PUT, 'PUT', '/api/livro-caixa/business-profile', a.token, { annualLimit: '1000', limitSource: 'teste', openingBalance: '100', openingBalanceDate: '2026-01-01' })
  const mk = (over: Record<string, unknown>) => call(R.entries.POST, 'POST', '/api/livro-caixa/entries', a.token, entry(over))
  await mk({ value: '500', date: '2026-01-10' })
  await mk({ value: '200', type: 'expense', category: 'Aluguel', date: '2026-01-15' })
  await mk({ value: '300', date: '2026-02-05' })
  await mk({ value: '1000', date: '2026-02-10', status: 'pending' })
  await mk({ value: '50', type: 'expense', category: 'Energia', date: '2026-02-11', status: 'pending' })
  await call(R.entries.POST, 'POST', '/api/livro-caixa/entries', b.token, entry({ value: '99999', date: '2026-02-01' }))

  const d = await (await call(R.dashboard.GET, 'GET', '/api/livro-caixa/dashboard?month=2026-02', a.token)).json()
  assert.equal(d.month.previousBalance, '400.00')
  assert.equal(d.month.revenues, '300.00')
  assert.equal(d.month.expenses, '0.00')
  assert.equal(d.month.finalBalance, '700.00')
  assert.equal(d.pending.count, 2)
  assert.equal(d.pending.revenues, '1000.00')
  assert.equal(d.pending.expenses, '50.00')
  assert.equal(d.limit.annualRevenue, '1800.00') // 500 + 300 + 1000 pendente, por competência
  assert.equal(d.limit.level, 'exceeded')
  assert.equal(d.evolution.length, 12)
  assert.deepEqual(d.expensesByCategory, [{ category: 'Energia', total: '50.00' }])
  assert.equal((await call(R.dashboard.GET, 'GET', '/api/livro-caixa/dashboard?month=2026-13', a.token)).status, 400)
})
