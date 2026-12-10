/**
 * Backup (exportar) e importação (pré-visualizar + confirmar) do Livro Caixa contra um Postgres DESCARTÁVEL.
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
    exp: await import('../../app/api/livro-caixa/backup/export/route'),
    preview: await import('../../app/api/livro-caixa/backup/import/preview/route'),
    commit: await import('../../app/api/livro-caixa/backup/import/commit/route'),
    entries: await import('../../app/api/livro-caixa/entries/route'),
    dashboard: await import('../../app/api/livro-caixa/dashboard/route'),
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
  const u = await prisma.user.create({ data: { email: `bk${++seq}-${Date.now()}@teste.com`, passwordHash: 'x', subscriptionPlan: plan } })
  return { id: u.id, token: auth.generateAccessToken({ sub: u.id, role: 'user' }) }
}

const H = (token?: string | null) => ({ 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) })

async function exportBackup(token?: string | null) {
  return R.exp.GET(new NextRequest('http://localhost/api/livro-caixa/backup/export', { headers: H(token) })) as Promise<Response>
}
function post(handler: any, path: string, token: string | null | undefined, body: unknown, raw?: string) {
  return handler(new NextRequest(`http://localhost${path}`, { method: 'POST', headers: H(token), body: raw ?? JSON.stringify(body) })) as Promise<Response>
}
const preview = (token: string | null | undefined, backup: unknown) => post(R.preview.POST, '/api/livro-caixa/backup/import/preview', token, { backup })
const commit = (token: string | null | undefined, backup: unknown, confirm: unknown = true) => post(R.commit.POST, '/api/livro-caixa/backup/import/commit', token, { backup, confirm })

async function dashboard(token: string, month = '2026-02') {
  return (await R.dashboard.GET(new NextRequest(`http://localhost/api/livro-caixa/dashboard?month=${month}`, { headers: H(token) }))).json()
}

async function seed(userId: string) {
  await prisma.businessProfile.create({ data: { userId, tradeName: 'Doces da Ana', openingBalance: '500.00', openingBalanceDate: new Date('2026-01-01T00:00:00.000Z'), annualLimit: '81000.00', limitSource: 'Portal do Empreendedor' } })
  await prisma.category.create({ data: { userId, name: 'Encomendas', type: 'revenue', color: '#10B981' } })
  await prisma.category.create({ data: { userId, name: 'Antiga', type: 'expense', color: '#EF4444', archivedAt: new Date() } })
  const base = { userId, category: 'Venda', status: 'completed' }
  const d = (s: string) => new Date(`${s}T00:00:00.000Z`)
  await prisma.transaction.create({ data: { ...base, type: 'revenue', description: 'Bolo', value: '50.00', date: d('2026-02-03') } })
  await prisma.transaction.create({ data: { ...base, type: 'revenue', description: 'Bolo', value: '50.00', date: d('2026-02-03') } }) // venda idêntica repetida
  await prisma.transaction.create({ data: { ...base, type: 'expense', category: 'Energia', description: 'Luz', value: '120.50', date: d('2026-02-10'), paymentMethod: 'pix', documentNumber: 'F-1', notes: 'conta de fev' } })
  await prisma.transaction.create({ data: { ...base, type: 'expense', category: 'Aluguel', description: 'Aluguel', value: '800.00', date: d('2026-02-20'), status: 'pending', competence: d('2026-02-01') } })
  await prisma.transaction.create({ data: { ...base, type: 'revenue', description: 'Cancelada', value: '999.00', date: d('2026-02-21'), status: 'cancelled' } })
}

// ───────────────────────── acesso ─────────────────────────

it('backup e importação exigem autenticação (401)', async () => {
  for (const token of [null, 'lixo.lixo.lixo']) {
    assert.equal((await exportBackup(token)).status, 401)
    assert.equal((await preview(token, {})).status, 401)
    assert.equal((await commit(token, {})).status, 401)
  }
})

it('free e basic recebem 403 PLAN_REQUIRED e nada é importado', async () => {
  const src = await mkUser()
  await seed(src.id)
  const backup = await (await exportBackup(src.token)).json()
  for (const plan of ['free', 'basic']) {
    const u = await mkUser(plan)
    assert.equal((await exportBackup(u.token)).status, 403)
    assert.equal((await preview(u.token, backup)).status, 403)
    assert.equal((await commit(u.token, backup)).status, 403)
    assert.equal(await prisma.transaction.count({ where: { userId: u.id } }), 0)
  }
})

// ───────────────────────── exportar ─────────────────────────

it('exportar: arquivo JSON para download, só com dados do dono, sem ids internos', async () => {
  const a = await mkUser(), b = await mkUser()
  await seed(a.id)
  await prisma.transaction.create({ data: { userId: b.id, type: 'revenue', description: 'Segredo de B', value: '1.00', date: new Date('2026-02-01T00:00:00.000Z') } })
  const res = await exportBackup(a.token)
  assert.equal(res.status, 200)
  assert.match(res.headers.get('content-type')!, /^application\/json/)
  assert.match(res.headers.get('content-disposition')!, /^attachment; filename="livro-caixa-backup-\d{4}-\d{2}-\d{2}\.json"$/)
  assert.equal(res.headers.get('cache-control'), 'no-store')
  const text = await res.text()
  const j = JSON.parse(text)
  assert.equal(j.formatVersion, 1)
  assert.equal(j.entries.length, 5) // inclui pendente e cancelado
  assert.ok(!text.includes('Segredo de B'))
  assert.ok(!text.includes(a.id), 'não pode expor o id do usuário')
  assert.ok(!/"(userId|importKey|recurrenceId|id)"/.test(text), 'sem campos internos')
  assert.deepEqual(j.entries.filter((e: any) => e.description === 'Bolo').map((e: any) => e.seq), [0, 1])
  assert.equal(j.profile.tradeName, 'Doces da Ana')
  assert.equal(j.profile.openingBalance, '500.00')
  assert.deepEqual(j.categories.map((c: any) => [c.name, c.archived]).sort(), [['Antiga', true], ['Encomendas', false]])
  assert.ok(await prisma.auditLog.findFirst({ where: { userId: a.id, action: 'livro_caixa.backup.export' } }))
})

// ───────────────────────── importar ─────────────────────────

it('restaurar numa conta nova: pré-visualização não grava; confirmação recria tudo com os mesmos saldos', async () => {
  const src = await mkUser(), dst = await mkUser()
  await seed(src.id)
  const backup = await (await exportBackup(src.token)).json()

  const pv = await preview(dst.token, backup)
  assert.equal(pv.status, 200)
  const p = await pv.json()
  assert.deepEqual({ create: p.toCreate, dup: p.duplicates, invalid: p.invalid.length }, { create: 5, dup: 0, invalid: 0 })
  assert.equal(p.profile, 'will_apply')
  assert.equal(p.categoriesToCreate, 2)
  assert.ok(Array.isArray(p.sample) && p.sample.length > 0)
  assert.equal(await prisma.transaction.count({ where: { userId: dst.id } }), 0, 'pré-visualização não grava')

  const cm = await commit(dst.token, backup)
  assert.equal(cm.status, 200)
  const c = await cm.json()
  assert.equal(c.created, 5)
  assert.equal(await prisma.transaction.count({ where: { userId: dst.id } }), 5)
  assert.equal(await prisma.transaction.count({ where: { userId: dst.id, description: 'Bolo' } }), 2, 'vendas idênticas não se perdem')

  const [ds, dd] = [await dashboard(src.token), await dashboard(dst.token)]
  assert.deepEqual(dd.month, ds.month)
  assert.equal(dd.balance, ds.balance)
  assert.deepEqual(dd.pending, ds.pending)

  const luz = await prisma.transaction.findFirstOrThrow({ where: { userId: dst.id, description: 'Luz' } })
  assert.equal(luz.paymentMethod, 'pix')
  assert.equal(luz.documentNumber, 'F-1')
  assert.equal(luz.notes, 'conta de fev')
  const cats = await prisma.category.findMany({ where: { userId: dst.id }, orderBy: { name: 'asc' } })
  assert.deepEqual(cats.map(x => [x.name, x.archivedAt !== null]), [['Antiga', true], ['Encomendas', false]])
  const prof = await prisma.businessProfile.findUniqueOrThrow({ where: { userId: dst.id } })
  assert.equal(prof.tradeName, 'Doces da Ana')
  assert.equal(prof.openingBalance.toFixed(2), '500.00')

  const again = await (await commit(dst.token, backup)).json()
  assert.equal(again.created, 0, 'importar de novo não duplica')
  assert.equal(await prisma.transaction.count({ where: { userId: dst.id } }), 5)
})

it('importar o próprio backup na mesma conta não cria nada (inclui lançamentos feitos pela tela)', async () => {
  const a = await mkUser()
  await seed(a.id)
  await post(R.entries.POST, '/api/livro-caixa/entries', a.token, { type: 'revenue', description: 'Pela tela', value: '10,00', date: '2026-02-05', category: 'Venda' })
  const backup = await (await exportBackup(a.token)).json()
  const p = await (await preview(a.token, backup)).json()
  assert.equal(p.toCreate, 0)
  assert.equal(p.duplicates, 6)
  assert.equal(p.profile, 'kept_current')
  assert.equal((await (await commit(a.token, backup)).json()).created, 0)
  assert.equal(await prisma.transaction.count({ where: { userId: a.id } }), 6)
})

it('linhas inválidas aparecem na pré-visualização e só as válidas são gravadas', async () => {
  const a = await mkUser()
  const backup = {
    formatVersion: 1,
    entries: [
      { date: '2026-02-01', type: 'revenue', description: 'ok', value: '10.00', category: 'Venda', status: 'completed', seq: 0 },
      { date: '2026-02-31', type: 'revenue', description: 'data ruim', value: '10.00' },
      { date: '2026-02-02', type: 'revenue', description: 'valor ruim', value: '-5' },
      { date: '2026-02-03', type: 'outro', description: 'tipo ruim', value: '5' },
    ],
  }
  const p = await (await preview(a.token, backup)).json()
  assert.equal(p.toCreate, 1)
  assert.deepEqual(p.invalid.map((x: any) => x.index), [1, 2, 3])
  assert.equal((await (await commit(a.token, backup)).json()).created, 1)
  assert.equal(await prisma.transaction.count({ where: { userId: a.id } }), 1)
})

it('campos internos do arquivo (userId, id, importKey, recurrenceId) são ignorados', async () => {
  const a = await mkUser(), b = await mkUser()
  const backup = { formatVersion: 1, entries: [{ date: '2026-02-01', type: 'revenue', description: 'x', value: '1.00', userId: b.id, id: 7, importKey: 'forjada', recurrenceId: '00000000-0000-0000-0000-000000000000' }] }
  assert.equal((await (await commit(a.token, backup)).json()).created, 1)
  const row = await prisma.transaction.findFirstOrThrow({ where: { userId: a.id } })
  assert.notEqual(row.importKey, 'forjada')
  assert.equal(row.recurrenceId, null)
  assert.equal(await prisma.transaction.count({ where: { userId: b.id } }), 0)
})

it('confirmação é obrigatória para gravar', async () => {
  const a = await mkUser()
  const backup = { formatVersion: 1, entries: [{ date: '2026-02-01', type: 'revenue', description: 'x', value: '1.00' }] }
  const semConfirm = await post(R.commit.POST, '/api/livro-caixa/backup/import/commit', a.token, { backup })
  assert.equal(semConfirm.status, 400, 'sem o campo confirm')
  for (const confirm of [false, 'true', 1, null]) {
    const res = await commit(a.token, backup, confirm)
    assert.equal(res.status, 400, String(confirm))
  }
  assert.equal(await prisma.transaction.count({ where: { userId: a.id } }), 0)
})

it('arquivo malformado, versão errada, linhas demais ou grande demais são recusados sem gravar', async () => {
  const a = await mkUser()
  const ruins: unknown[] = [
    null, 'texto', { formatVersion: 2, entries: [] }, { entries: [] }, { formatVersion: 1 },
    { formatVersion: 1, entries: Array.from({ length: 5001 }, () => ({})) },
  ]
  for (const b of ruins) {
    assert.equal((await preview(a.token, b)).status, 400, JSON.stringify(b)?.slice(0, 60))
    assert.equal((await commit(a.token, b)).status, 400)
  }
  assert.equal((await post(R.preview.POST, '/x', a.token, null, '{não é json')).status, 400)
  const huge = JSON.stringify({ backup: { formatVersion: 1, entries: [], pad: 'x'.repeat(6 * 1024 * 1024) } })
  assert.equal((await post(R.preview.POST, '/x', a.token, null, huge)).status, 413)
  assert.equal(await prisma.transaction.count({ where: { userId: a.id } }), 0)
})

it('dados da empresa já configurados não são sobrescritos pelo backup', async () => {
  const src = await mkUser(), dst = await mkUser()
  await seed(src.id)
  await prisma.businessProfile.create({ data: { userId: dst.id, tradeName: 'Minha Loja', openingBalance: '10.00' } })
  const backup = await (await exportBackup(src.token)).json()
  assert.equal((await (await preview(dst.token, backup)).json()).profile, 'kept_current')
  await commit(dst.token, backup)
  const prof = await prisma.businessProfile.findUniqueOrThrow({ where: { userId: dst.id } })
  assert.equal(prof.tradeName, 'Minha Loja')
  assert.equal(prof.openingBalance.toFixed(2), '10.00')
})

it('importação é auditada com contagens (sem conteúdo dos lançamentos)', async () => {
  const src = await mkUser(), dst = await mkUser()
  await seed(src.id)
  await commit(dst.token, await (await exportBackup(src.token)).json())
  const log = await prisma.auditLog.findFirstOrThrow({ where: { userId: dst.id, action: 'livro_caixa.backup.import' } })
  assert.equal((log.afterData as any).created, 5)
  assert.ok(!JSON.stringify(log).includes('Bolo'))
})
