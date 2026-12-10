/**
 * Exportação do Livro Caixa (CSV/XLSX/PDF) contra um Postgres DESCARTÁVEL.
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
let csv: typeof import('../../lib/livro-caixa/csv')
let R: Record<string, any>

before(async () => {
  if (!URL) return
  prisma = new PrismaClient({ datasourceUrl: URL })
  ;(globalThis as any).prisma = prisma
  auth = await import('../../lib/auth')
  csv = await import('../../lib/livro-caixa/csv')
  R = {
    exp: await import('../../app/api/livro-caixa/export/[format]/route'),
    report: await import('../../app/api/livro-caixa/reports/[kind]/route'),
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
  const u = await prisma.user.create({ data: { email: `exp${++seq}-${Date.now()}@teste.com`, passwordHash: 'x', subscriptionPlan: plan } })
  return { id: u.id, token: auth.generateAccessToken({ sub: u.id, role: 'user' }) }
}

function get(format: string, query: string, token?: string | null) {
  const req = new NextRequest(`http://localhost/api/livro-caixa/export/${format}${query}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  })
  return R.exp.GET(req, { params: { format } }) as Promise<Response>
}

async function seed(userId: string) {
  await prisma.businessProfile.create({ data: { userId, tradeName: 'Doces da Ana', openingBalance: '1000.00' } })
  const base = { userId, category: 'Venda', status: 'completed' }
  await prisma.transaction.create({ data: { ...base, type: 'revenue', description: 'Venda segredo A', value: '300.00', date: new Date('2026-02-03T00:00:00.000Z') } })
  await prisma.transaction.create({ data: { ...base, type: 'expense', category: 'Energia', description: 'Luz', value: '120.50', date: new Date('2026-02-10T00:00:00.000Z') } })
}

it('exportação exige autenticação (401) em todos os formatos', async () => {
  for (const f of ['csv', 'xlsx', 'pdf']) {
    for (const token of [null, 'lixo.lixo.lixo']) {
      assert.equal((await get(f, '?month=2026-02', token)).status, 401, `${f} token=${token}`)
    }
  }
})

it('free e basic recebem 403 PLAN_REQUIRED e nenhum arquivo', async () => {
  for (const plan of ['free', 'basic']) {
    const u = await mkUser(plan)
    const res = await get('csv', '?month=2026-02', u.token)
    assert.equal(res.status, 403)
    assert.equal((await res.json()).code, 'PLAN_REQUIRED')
  }
})

it('CSV: arquivo para download, sem cache, com os mesmos números do relatório em tela', async () => {
  const a = await mkUser()
  await seed(a.id)
  const res = await get('csv', '?month=2026-02', a.token)
  assert.equal(res.status, 200)
  assert.match(res.headers.get('content-type')!, /^text\/csv; charset=utf-8/)
  assert.equal(res.headers.get('content-disposition'), 'attachment; filename="livro-caixa-2026-02.csv"')
  assert.equal(res.headers.get('cache-control'), 'no-store')
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
  const rows = csv.parseCsv(await res.text())
  const final = rows.at(-1)!
  assert.equal(final[1], 'Saldo final')

  const screen = await (await R.report.GET(new NextRequest('http://localhost/api/livro-caixa/reports/livro?month=2026-02', { headers: { Authorization: `Bearer ${a.token}` } }), { params: { kind: 'livro' } })).json()
  assert.equal(final[8], screen.summary.finalBalance.replace('.', ','))
  assert.equal(final[8], '1179,50')
})

it('XLSX e PDF: tipos corretos e conteúdo válido', async () => {
  const a = await mkUser('premium')
  await seed(a.id)
  const x = await get('xlsx', '?year=2026', a.token)
  assert.equal(x.status, 200)
  assert.equal(x.headers.get('content-type'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  assert.equal(x.headers.get('content-disposition'), 'attachment; filename="livro-caixa-2026.xlsx"')
  assert.equal(Buffer.from(await x.arrayBuffer()).subarray(0, 2).toString(), 'PK')

  const p = await get('pdf', '?from=2026-02-01&to=2026-02-15', a.token)
  assert.equal(p.status, 200)
  assert.equal(p.headers.get('content-type'), 'application/pdf')
  assert.equal(p.headers.get('content-disposition'), 'attachment; filename="livro-caixa-2026-02-01_2026-02-15.pdf"')
  assert.equal(Buffer.from(await p.arrayBuffer()).subarray(0, 5).toString(), '%PDF-')
})

it('formato desconhecido → 404; período inválido → 400', async () => {
  const a = await mkUser()
  assert.equal((await get('docx', '?month=2026-02', a.token)).status, 404)
  assert.equal((await get('..%2Fetc', '?month=2026-02', a.token)).status, 404)
  for (const q of ['', '?month=2026-13', '?year=2026&month=2026-02', '?from=2026-03-10&to=2026-03-01']) {
    assert.equal((await get('csv', q, a.token)).status, 400, q)
  }
})

it('isolamento: o arquivo do usuário B não contém nada do usuário A', async () => {
  const a = await mkUser(), b = await mkUser()
  await seed(a.id)
  const text = await (await get('csv', '?month=2026-02', b.token)).text()
  assert.ok(!/segredo A|Luz|1179,50|300,00/.test(text), text)
})

it('exportação é auditada (formato e período, sem valores)', async () => {
  const a = await mkUser()
  await seed(a.id)
  await get('pdf', '?month=2026-02', a.token)
  const log = await prisma.auditLog.findFirstOrThrow({ where: { userId: a.id, action: 'livro_caixa.export' } })
  const after = log.afterData as any
  assert.equal(after.format, 'pdf')
  assert.equal(after.from, '2026-02-01')
  assert.ok(!JSON.stringify(log).includes('1179'))
})
