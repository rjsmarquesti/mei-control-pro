/**
 * Criação de usuário pelo painel admin contra um Postgres DESCARTÁVEL
 * (TEST_DATABASE_URL; ver livro-caixa.integration.test.ts).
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
let route: typeof import('../../app/api/admin/users/create/route')

before(async () => {
  if (!URL) return
  prisma = new PrismaClient({ datasourceUrl: URL })
  ;(globalThis as any).prisma = prisma
  auth = await import('../../lib/auth')
  route = await import('../../app/api/admin/users/create/route')
})

beforeEach(async () => {
  if (!URL) return
  for (const t of ['leads', 'audit_logs', 'refresh_tokens', 'users']) {
    await prisma.$executeRawUnsafe(`DELETE FROM "${t}"`)
  }
})

after(async () => { if (URL) await prisma.$disconnect() })

async function mkAdmin() {
  const u = await prisma.user.create({ data: { email: `admin-${Date.now()}@teste.com`, passwordHash: 'x', role: 'admin' } })
  return auth.generateAccessToken({ sub: u.id, role: 'admin' })
}

function post(token: string | null, body: unknown) {
  return route.POST(new NextRequest('http://localhost/api/admin/users/create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  }))
}

const valid = (over: Record<string, unknown> = {}) => ({ name: 'Fulano', email: 'fulano@teste.com', password: 'senha-forte-123', plan: 'free', ...over })

it('sem token é recusado (401) e usuário comum não cria (403)', async () => {
  assert.equal((await post(null, valid())).status, 401)
  const u = await prisma.user.create({ data: { email: 'comum@teste.com', passwordHash: 'x' } })
  assert.equal((await post(auth.generateAccessToken({ sub: u.id, role: 'user' }), valid())).status, 403)
  assert.equal(await prisma.user.count({ where: { email: 'fulano@teste.com' } }), 0)
})

it('cria o usuário com e-mail em minúsculas e sem espaços', async () => {
  const token = await mkAdmin()
  const res = await post(token, valid({ email: '  Fulano@Teste.COM ' }))
  assert.equal(res.status, 200)
  const u = await prisma.user.findFirstOrThrow({ where: { email: 'fulano@teste.com' } })
  assert.equal(u.role, 'user')
  assert.equal(u.status, 'active')
  assert.equal(await prisma.user.count({ where: { email: { contains: 'Fulano' } } }), 0)
})

it('e-mail já cadastrado devolve 409 com mensagem clara, sem texto do Prisma', async () => {
  const token = await mkAdmin()
  assert.equal((await post(token, valid())).status, 200)
  for (const email of ['fulano@teste.com', 'FULANO@teste.com', ' Fulano@Teste.com ']) {
    const res = await post(token, valid({ email }))
    assert.equal(res.status, 409, email)
    const body = await res.json()
    assert.equal(body.error, 'Este email já está cadastrado')
    assert.ok(!/prisma|invocation|constraint/i.test(JSON.stringify(body)))
  }
  assert.equal(await prisma.user.count({ where: { email: 'fulano@teste.com' } }), 1)
})

it('senha curta (menos de 8) é recusada com 400 e nada é gravado', async () => {
  const token = await mkAdmin()
  const res = await post(token, valid({ password: '1234567' }))
  assert.equal(res.status, 400)
  assert.equal((await res.json()).error, 'A senha precisa ter no mínimo 8 caracteres')
  assert.equal(await prisma.user.count({ where: { email: 'fulano@teste.com' } }), 0)
})

it('e-mail ou senha ausentes continuam devolvendo 400', async () => {
  const token = await mkAdmin()
  assert.equal((await post(token, { password: 'senha-forte-123' })).status, 400)
  assert.equal((await post(token, { email: 'x@teste.com' })).status, 400)
})

it('erro inesperado devolve 500 genérico, sem vazar o texto interno', async () => {
  const token = await mkAdmin()
  const res = await post(token, valid({ plan: 'premium', name: { objeto: 'inválido' } }))
  assert.equal(res.status, 500)
  const body = await res.json()
  assert.equal(body.error, 'Erro ao criar usuário')
  assert.ok(!/prisma|invocation|argument/i.test(JSON.stringify(body)))
})
