/**
 * Recorrências do Livro Caixa contra um Postgres DESCARTÁVEL (ver livro-caixa.integration.test.ts).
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
let dates: typeof import('../../lib/livro-caixa/dates')
let lib: typeof import('../../lib/livro-caixa/recurrences')
let R: Record<string, any>

before(async () => {
  if (!URL) return
  prisma = new PrismaClient({ datasourceUrl: URL })
  ;(globalThis as any).prisma = prisma
  auth = await import('../../lib/auth')
  dates = await import('../../lib/livro-caixa/dates')
  lib = await import('../../lib/livro-caixa/recurrences')
  R = {
    list: await import('../../app/api/livro-caixa/recurrences/route'),
    one: await import('../../app/api/livro-caixa/recurrences/[id]/route'),
    run: await import('../../app/api/livro-caixa/recurrences/run/route'),
    entries: await import('../../app/api/livro-caixa/entries/route'),
    dashboard: await import('../../app/api/livro-caixa/dashboard/route'),
  }
})

beforeEach(async () => {
  if (!URL) return
  delete process.env.RECURRENCE_CRON_SECRET
  for (const t of ['attachments', 'transactions', 'recurrences', 'business_profiles', 'categories', 'audit_logs', 'refresh_tokens', 'users']) {
    await prisma.$executeRawUnsafe(`DELETE FROM "${t}"`)
  }
})

after(async () => { if (URL) await prisma.$disconnect() })

let seq = 0
async function mkUser(plan = 'pro') {
  const u = await prisma.user.create({ data: { email: `r${++seq}-${Date.now()}@teste.com`, passwordHash: 'x', subscriptionPlan: plan } })
  return { id: u.id, token: auth.generateAccessToken({ sub: u.id, role: 'user' }) }
}

function call(handler: (req: NextRequest, ctx?: any) => Promise<Response>, method: string, path: string, token?: string | null, body?: unknown, params?: Record<string, string>, headers: Record<string, string> = {}) {
  const req = new NextRequest(`http://localhost${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return handler(req, params ? { params } : undefined)
}

/** Dia 1 do mês, `back` meses antes do mês corrente (em São Paulo). Dia 1 nunca é futuro. */
function firstOfMonth(back: number): string {
  const [y, m] = dates.todaySP().split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 - back, 1))
  return d.toISOString().slice(0, 10)
}

function yesterday(): string {
  const [y, m, d] = dates.todaySP().split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10)
}

const rec = (over: Record<string, unknown> = {}) => ({
  type: 'expense', description: 'Aluguel', value: '1500.00', category: 'Aluguel', frequency: 'monthly', startDate: firstOfMonth(2), ...over,
})

async function create(token: string, over: Record<string, unknown> = {}) {
  const res = await call(R.list.POST, 'POST', '/api/livro-caixa/recurrences', token, rec(over))
  return { res, json: await res.json() }
}

// ───────────────────────── autenticação e plano ─────────────────────────

it('toda rota de recorrência exige autenticação (401)', async () => {
  const cases: [string, string, any, any?][] = [
    ['GET', '/api/livro-caixa/recurrences', R.list.GET],
    ['POST', '/api/livro-caixa/recurrences', R.list.POST, rec()],
    ['PATCH', '/api/livro-caixa/recurrences/x', R.one.PATCH, { status: 'paused' }],
  ]
  for (const [method, path, handler, body] of cases) {
    for (const token of [null, 'lixo.lixo.lixo']) {
      const res = await call(handler, method, path, token, body, { id: 'x' })
      assert.equal(res.status, 401, `${method} ${path} (token=${token})`)
    }
  }
})

it('planos free e basic recebem 403 PLAN_REQUIRED e nada é gravado', async () => {
  for (const plan of ['free', 'basic']) {
    const u = await mkUser(plan)
    const g = await call(R.list.GET, 'GET', '/api/livro-caixa/recurrences', u.token)
    assert.equal(g.status, 403)
    assert.equal((await g.json()).code, 'PLAN_REQUIRED')
    const p = await call(R.list.POST, 'POST', '/api/livro-caixa/recurrences', u.token, rec())
    assert.equal(p.status, 403)
    assert.equal(await prisma.recurrence.count({ where: { userId: u.id } }), 0)
    assert.equal(await prisma.transaction.count({ where: { userId: u.id } }), 0)
  }
})

// ───────────────────────── criação e geração ─────────────────────────

it('POST cria a recorrência do dono do token e gera as ocorrências até hoje como pendentes', async () => {
  const a = await mkUser(), b = await mkUser()
  const { res, json } = await create(a.token, { userId: b.id, status: 'cancelled', id: 'forjado' })
  assert.equal(res.status, 201)
  assert.equal(json.status, 'active')
  assert.equal(json.value, '1500.00')
  const row = await prisma.recurrence.findFirstOrThrow({ where: { id: json.id } })
  assert.equal(row.userId, a.id)
  assert.equal(await prisma.recurrence.count({ where: { userId: b.id } }), 0)

  const txs = await prisma.transaction.findMany({ where: { userId: a.id }, orderBy: { date: 'asc' } })
  assert.equal(txs.length, 3) // 2 meses atrás, mês passado, mês corrente (todos dia 1)
  for (const t of txs) {
    assert.equal(t.recurrenceId, json.id)
    assert.equal(t.status, 'pending')
    assert.equal(t.type, 'expense')
    assert.equal(t.description, 'Aluguel')
    assert.equal(t.category, 'Aluguel')
    assert.equal(t.value.toFixed(2), '1500.00')
  }
  assert.deepEqual(txs.map(t => t.date.toISOString().slice(0, 10)), [firstOfMonth(2), firstOfMonth(1), firstOfMonth(0)])
})

it('rodar a geração de novo não duplica nada (idempotente)', async () => {
  const a = await mkUser()
  await create(a.token)
  process.env.RECURRENCE_CRON_SECRET = 'segredo-de-teste-com-mais-de-trinta-caracteres'
  for (let i = 0; i < 3; i++) {
    const r = await call(R.run.POST, 'POST', '/api/livro-caixa/recurrences/run', null, undefined, undefined, { 'x-cron-secret': process.env.RECURRENCE_CRON_SECRET })
    assert.equal(r.status, 200)
  }
  await call(R.list.GET, 'GET', '/api/livro-caixa/recurrences', a.token)
  assert.equal(await prisma.transaction.count({ where: { userId: a.id } }), 3)
})

it('valida a entrada: frequência, valores, datas e limites', async () => {
  const a = await mkUser()
  const ruins = [
    rec({ frequency: 'diaria' }), rec({ value: '-5' }), rec({ value: '0' }), rec({ value: 'abc' }),
    rec({ description: '' }), rec({ type: 'outro' }),
    rec({ endDate: firstOfMonth(5) }), // fim antes do início
    rec({ startDate: '2020-01-01' }), // mais de 5 anos para trás
    rec({ startDate: '2099-01-01' }), // longe demais no futuro
    rec({ startDate: '31/12/2026' }),
  ]
  for (const body of ruins) {
    const res = await call(R.list.POST, 'POST', '/api/livro-caixa/recurrences', a.token, body)
    assert.equal(res.status, 400, JSON.stringify(body))
  }
  assert.equal(await prisma.recurrence.count({ where: { userId: a.id } }), 0)
  assert.equal(await prisma.transaction.count({ where: { userId: a.id } }), 0)
})

it('respeita a data final: não gera depois dela', async () => {
  const a = await mkUser()
  const { json } = await create(a.token, { endDate: firstOfMonth(1) })
  assert.equal(json.endDate, firstOfMonth(1))
  assert.equal(await prisma.transaction.count({ where: { userId: a.id } }), 2)
})

// ───────────────────────── pausar, retomar, cancelar ─────────────────────────

it('pausada não gera; retomada gera só daqui pra frente (não cria os meses da pausa)', async () => {
  const a = await mkUser()
  const { json } = await create(a.token, { startDate: firstOfMonth(1) }) // 2 lançamentos
  assert.equal(await prisma.transaction.count({ where: { userId: a.id } }), 2)

  const pause = await call(R.one.PATCH, 'PATCH', `/api/livro-caixa/recurrences/${json.id}`, a.token, { status: 'paused' }, { id: json.id })
  assert.equal(pause.status, 200)
  assert.equal((await pause.json()).status, 'paused')

  // recua o início no banco para criar "lacunas" no passado (meses em que ficou pausada)
  await prisma.recurrence.update({ where: { id: json.id }, data: { startDate: new Date(`${firstOfMonth(3)}T00:00:00.000Z`) } })
  await call(R.list.GET, 'GET', '/api/livro-caixa/recurrences', a.token)
  assert.equal(await prisma.transaction.count({ where: { userId: a.id } }), 2, 'pausada não pode gerar')

  const resume = await call(R.one.PATCH, 'PATCH', `/api/livro-caixa/recurrences/${json.id}`, a.token, { status: 'active' }, { id: json.id })
  assert.equal(resume.status, 200)
  assert.equal(await prisma.transaction.count({ where: { userId: a.id } }), 2, 'retomada não cria os meses da pausa')
  const row = await prisma.recurrence.findFirstOrThrow({ where: { id: json.id } })
  assert.equal(row.skippedThrough?.toISOString().slice(0, 10), yesterday())

  // daqui pra frente continua: o próximo mês é gerado normalmente
  await lib.materializeRecurrences({ onlyUserId: a.id, today: firstOfMonth(-1) })
  const txs = await prisma.transaction.findMany({ where: { userId: a.id }, orderBy: { date: 'asc' } })
  assert.deepEqual(txs.map(t => t.date.toISOString().slice(0, 10)), [firstOfMonth(1), firstOfMonth(0), firstOfMonth(-1)])
})

it('retomar no mesmo dia de uma ocorrência ainda gera a de hoje', async () => {
  const a = await mkUser()
  const today = dates.todaySP()
  const { json } = await create(a.token, { startDate: today })
  await call(R.one.PATCH, 'PATCH', `/api/livro-caixa/recurrences/${json.id}`, a.token, { status: 'paused' }, { id: json.id })
  await prisma.transaction.deleteMany({ where: { recurrenceId: json.id } }) // como se hoje tivesse passado pausada
  await call(R.one.PATCH, 'PATCH', `/api/livro-caixa/recurrences/${json.id}`, a.token, { status: 'active' }, { id: json.id })
  const txs = await prisma.transaction.findMany({ where: { recurrenceId: json.id } })
  assert.deepEqual(txs.map(t => t.date.toISOString().slice(0, 10)), [today])
})

it('quem ficou sem Pro e voltou não recebe os lançamentos do período sem plano', async () => {
  const a = await mkUser('pro')
  const { json } = await create(a.token, { startDate: firstOfMonth(1) }) // 2 lançamentos
  assert.equal(await prisma.transaction.count({ where: { userId: a.id } }), 2)

  // perde o plano e abre o painel: nada é gerado e o período fica marcado como pulado
  await prisma.user.update({ where: { id: a.id }, data: { subscriptionPlan: 'free' } })
  assert.equal((await call(R.dashboard.GET, 'GET', '/api/livro-caixa/dashboard', a.token)).status, 200)
  const marked = await prisma.recurrence.findFirstOrThrow({ where: { id: json.id } })
  assert.equal(marked.skippedThrough?.toISOString().slice(0, 10), dates.todaySP())

  // lacunas no passado (meses sem plano) e volta ao Pro: nada atrasado é criado
  await prisma.recurrence.update({ where: { id: json.id }, data: { startDate: new Date(`${firstOfMonth(3)}T00:00:00.000Z`) } })
  await prisma.user.update({ where: { id: a.id }, data: { subscriptionPlan: 'pro' } })
  await call(R.list.GET, 'GET', '/api/livro-caixa/recurrences', a.token)
  assert.equal(await prisma.transaction.count({ where: { userId: a.id } }), 2, 'meses sem plano não são criados')

  // o próximo mês volta a ser gerado
  await lib.materializeRecurrences({ onlyUserId: a.id, today: firstOfMonth(-1) })
  assert.equal(await prisma.transaction.count({ where: { userId: a.id } }), 3)
})

it('a tarefa diária também marca o período sem plano e nunca recua a marca', async () => {
  const f = await mkUser('free')
  const r = await prisma.recurrence.create({ data: { userId: f.id, type: 'expense', description: 'Internet', category: 'Internet', value: '100.00', frequency: 'monthly', startDate: new Date(`${firstOfMonth(1)}T00:00:00.000Z`) } })
  process.env.RECURRENCE_CRON_SECRET = 'segredo-de-teste-com-mais-de-trinta-caracteres'
  const run = await call(R.run.POST, 'POST', '/api/livro-caixa/recurrences/run', null, undefined, undefined, { 'x-cron-secret': process.env.RECURRENCE_CRON_SECRET })
  assert.equal(run.status, 200)
  assert.equal((await prisma.recurrence.findFirstOrThrow({ where: { id: r.id } })).skippedThrough?.toISOString().slice(0, 10), dates.todaySP())

  // rodar com uma data anterior não diminui a marca
  await lib.materializeRecurrences({ onlyUserId: f.id, today: firstOfMonth(2) })
  assert.equal((await prisma.recurrence.findFirstOrThrow({ where: { id: r.id } })).skippedThrough?.toISOString().slice(0, 10), dates.todaySP())
  assert.equal(await prisma.transaction.count({ where: { userId: f.id } }), 0)
})

it('cancelada não gera mais, mantém os lançamentos já criados e não pode ser reativada', async () => {
  const a = await mkUser()
  const { json } = await create(a.token, { startDate: firstOfMonth(1) })
  const cancel = await call(R.one.PATCH, 'PATCH', `/api/livro-caixa/recurrences/${json.id}`, a.token, { status: 'cancelled' }, { id: json.id })
  assert.equal(cancel.status, 200)
  assert.equal(await prisma.transaction.count({ where: { userId: a.id } }), 2)

  const back = await call(R.one.PATCH, 'PATCH', `/api/livro-caixa/recurrences/${json.id}`, a.token, { status: 'active' }, { id: json.id })
  assert.equal(back.status, 409)
  assert.equal((await prisma.recurrence.findFirstOrThrow({ where: { id: json.id } })).status, 'cancelled')

  await prisma.recurrence.update({ where: { id: json.id }, data: { startDate: new Date(`${firstOfMonth(3)}T00:00:00.000Z`) } })
  await call(R.list.GET, 'GET', '/api/livro-caixa/recurrences', a.token)
  assert.equal(await prisma.transaction.count({ where: { userId: a.id } }), 2)
})

it('editar valor/descrição vale só para os próximos; os já gerados não mudam', async () => {
  const a = await mkUser()
  const { json } = await create(a.token, { startDate: firstOfMonth(1) })
  const up = await call(R.one.PATCH, 'PATCH', `/api/livro-caixa/recurrences/${json.id}`, a.token, { value: '1600,00', description: 'Aluguel reajustado' }, { id: json.id })
  assert.equal(up.status, 200)
  const out = await up.json()
  assert.equal(out.value, '1600.00')
  const txs = await prisma.transaction.findMany({ where: { userId: a.id } })
  assert.ok(txs.every(t => t.value.toFixed(2) === '1500.00' && t.description === 'Aluguel'))
})

it('PATCH ignora campos que não pode mudar (userId, frequência, início, id) e rejeita corpo vazio', async () => {
  const a = await mkUser(), b = await mkUser()
  const { json } = await create(a.token)
  const res = await call(R.one.PATCH, 'PATCH', `/api/livro-caixa/recurrences/${json.id}`, a.token, { userId: b.id, frequency: 'weekly', startDate: '2026-01-01', description: 'Novo nome' }, { id: json.id })
  assert.equal(res.status, 200)
  const row = await prisma.recurrence.findFirstOrThrow({ where: { id: json.id } })
  assert.equal(row.userId, a.id)
  assert.equal(row.frequency, 'monthly')
  assert.equal(row.startDate.toISOString().slice(0, 10), firstOfMonth(2))
  assert.equal(row.description, 'Novo nome')
  const empty = await call(R.one.PATCH, 'PATCH', `/api/livro-caixa/recurrences/${json.id}`, a.token, {}, { id: json.id })
  assert.equal(empty.status, 400)
})

// ───────────────────────── isolamento entre usuários ─────────────────────────

it('usuário B não vê nem altera a recorrência do usuário A', async () => {
  const a = await mkUser(), b = await mkUser()
  const { json } = await create(a.token)

  const list = await (await call(R.list.GET, 'GET', '/api/livro-caixa/recurrences', b.token)).json()
  assert.equal(list.items.length, 0)

  for (const status of ['paused', 'cancelled']) {
    const res = await call(R.one.PATCH, 'PATCH', `/api/livro-caixa/recurrences/${json.id}`, b.token, { status }, { id: json.id })
    assert.equal(res.status, 404)
  }
  assert.equal((await prisma.recurrence.findFirstOrThrow({ where: { id: json.id } })).status, 'active')
  assert.equal(await prisma.transaction.count({ where: { userId: b.id } }), 0)

  const bad = await call(R.one.PATCH, 'PATCH', '/api/livro-caixa/recurrences/nao-e-uuid', a.token, { status: 'paused' }, { id: 'nao-e-uuid' })
  assert.equal(bad.status, 404)
})

it('GET lista só as do próprio usuário com a contagem de lançamentos gerados', async () => {
  const a = await mkUser(), b = await mkUser()
  await create(a.token)
  await create(b.token, { description: 'Internet' })
  const list = await (await call(R.list.GET, 'GET', '/api/livro-caixa/recurrences', a.token)).json()
  assert.equal(list.items.length, 1)
  assert.equal(list.items[0].description, 'Aluguel')
  assert.equal(list.items[0].generatedCount, 3)
})

// ───────────────────────── endpoint do agendador ─────────────────────────

it('run: sem segredo configurado devolve 503 (nunca aceita "vazio")', async () => {
  const r = await call(R.run.POST, 'POST', '/api/livro-caixa/recurrences/run', null, undefined, undefined, { 'x-cron-secret': '' })
  assert.equal(r.status, 503)
})

it('run: segredo ausente ou errado é recusado e token de usuário não substitui o segredo', async () => {
  process.env.RECURRENCE_CRON_SECRET = 'segredo-de-teste-com-mais-de-trinta-caracteres'
  const a = await mkUser()
  const sem = await call(R.run.POST, 'POST', '/api/livro-caixa/recurrences/run', null)
  assert.equal(sem.status, 401)
  const errado = await call(R.run.POST, 'POST', '/api/livro-caixa/recurrences/run', null, undefined, undefined, { 'x-cron-secret': 'errado' })
  assert.equal(errado.status, 401)
  const comToken = await call(R.run.POST, 'POST', '/api/livro-caixa/recurrences/run', a.token)
  assert.equal(comToken.status, 401)
})

it('run: com o segredo certo gera para todos os usuários Pro+, pula planos sem direito e não vaza dados', async () => {
  const pro = await mkUser('pro'), free = await mkUser('free')
  // cria direto no banco, sem passar pela rota (simula quem perdeu o plano depois)
  for (const u of [pro, free]) {
    await prisma.recurrence.create({ data: { userId: u.id, type: 'expense', description: 'Segredo do cliente', category: 'Aluguel', value: '10.00', frequency: 'monthly', startDate: new Date(`${firstOfMonth(1)}T00:00:00.000Z`) } })
  }
  process.env.RECURRENCE_CRON_SECRET = 'segredo-de-teste-com-mais-de-trinta-caracteres'
  const r = await call(R.run.POST, 'POST', '/api/livro-caixa/recurrences/run', null, undefined, undefined, { 'x-cron-secret': process.env.RECURRENCE_CRON_SECRET })
  assert.equal(r.status, 200)
  const body = await r.json()
  assert.equal(body.created, 2)
  assert.ok(!JSON.stringify(body).includes('Segredo do cliente'))
  assert.equal(await prisma.transaction.count({ where: { userId: pro.id } }), 2)
  assert.equal(await prisma.transaction.count({ where: { userId: free.id } }), 0)
})

// ───────────────────────── integração com o painel ─────────────────────────

it('abrir o painel gera as ocorrências que faltam (Pro+) e elas aparecem como pendentes', async () => {
  const a = await mkUser()
  await prisma.recurrence.create({ data: { userId: a.id, type: 'expense', description: 'Internet', category: 'Internet', value: '100.00', frequency: 'monthly', startDate: new Date(`${firstOfMonth(0)}T00:00:00.000Z`) } })
  const d = await (await call(R.dashboard.GET, 'GET', '/api/livro-caixa/dashboard', a.token)).json()
  assert.equal(d.pending.count, 1)
  assert.equal(d.pending.expenses, '100.00')
})

it('painel de plano free não gera ocorrências (e continua funcionando)', async () => {
  const f = await mkUser('free')
  await prisma.recurrence.create({ data: { userId: f.id, type: 'expense', description: 'Internet', category: 'Internet', value: '100.00', frequency: 'monthly', startDate: new Date(`${firstOfMonth(0)}T00:00:00.000Z`) } })
  const res = await call(R.dashboard.GET, 'GET', '/api/livro-caixa/dashboard', f.token)
  assert.equal(res.status, 200)
  assert.equal(await prisma.transaction.count({ where: { userId: f.id } }), 0)
})

it('auditoria registra criação e mudança de status sem dados financeiros em excesso', async () => {
  const a = await mkUser()
  const { json } = await create(a.token)
  await call(R.one.PATCH, 'PATCH', `/api/livro-caixa/recurrences/${json.id}`, a.token, { status: 'paused' }, { id: json.id })
  const logs = await prisma.auditLog.findMany({ where: { userId: a.id }, orderBy: { createdAt: 'asc' } })
  const actions = logs.map(l => l.action)
  assert.ok(actions.includes('livro_caixa.recurrence.create'), actions.join(','))
  assert.ok(actions.includes('livro_caixa.recurrence.update'), actions.join(','))
})
