/**
 * Execução da exclusão LGPD (anonimização após a carência), contra o Postgres DESCARTÁVEL.
 */
import { test, before, beforeEach, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { PrismaClient } from '@prisma/client'

const URL = process.env.TEST_DATABASE_URL
const it = URL ? test : test.skip

const DAY = 86_400_000
const daysAgo = (d: number) => new Date(Date.now() - d * DAY)

let prisma: PrismaClient
let lgpd: typeof import('../../lib/lgpd-deletion')
let bcrypt: typeof import('bcryptjs')
let tmpDir: string

before(async () => {
  if (!URL) return
  prisma = new PrismaClient({ datasourceUrl: URL })
  ;(globalThis as any).prisma = prisma
  lgpd = await import('../../lib/lgpd-deletion')
  bcrypt = (await import('bcryptjs')).default as any
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lgpd-anexos-'))
  process.env.ATTACHMENTS_DIR = tmpDir
})

beforeEach(async () => {
  if (!URL) return
  for (const t of ['attachments', 'transactions', 'recurrences', 'business_profiles', 'categories', 'das_payments', 'map_leads',
    'consents', 'lgpd_requests', 'audit_logs', 'refresh_tokens', 'password_reset_tokens', 'crm_notes', 'leads', 'users']) {
    await prisma.$executeRawUnsafe(`DELETE FROM "${t}"`)
  }
})

after(async () => {
  if (!URL) return
  await prisma.$disconnect()
  fs.rmSync(tmpDir, { recursive: true, force: true })
})

let seq = 0
async function mkUserWithData(opts: { requestedDaysAgo?: number; requestStatus?: string; userStatus?: string } = {}) {
  const email = `p${++seq}-${Date.now()}@teste.com`
  const u = await prisma.user.create({
    data: {
      email, passwordHash: await bcrypt.hash('senha-original-123', 4), name: 'Maria Silva', phone: '61999990000',
      city: 'Brasília', company: 'Maria Doces', cnpj: '12345678000199', activity: 'Doces', meiSince: '2020',
      subscriptionPlan: 'pro', subscriptionExpiresAt: new Date(Date.now() + 10 * DAY), status: opts.userStatus ?? 'deletion_requested',
    },
  })
  const t = await prisma.transaction.create({ data: { userId: u.id, type: 'revenue', description: 'Venda', category: 'Vendas', value: '10.00', date: new Date('2026-11-01'), status: 'completed', counterparty: 'João Cliente' } })
  const storedName = `${seq}-anexo.pdf`
  fs.writeFileSync(path.join(tmpDir, storedName), '%PDF-teste')
  await prisma.attachment.create({ data: { userId: u.id, transactionId: t.id, storedName, originalName: 'nota.pdf', mime: 'application/pdf', size: 10, sha256: 'x' } })
  await prisma.category.create({ data: { userId: u.id, name: 'Vendas', type: 'revenue' } })
  await prisma.businessProfile.create({ data: { userId: u.id, tradeName: 'Maria Doces', ownerName: 'Maria' } })
  await prisma.consent.create({ data: { userId: u.id, termsVersion: '1', privacyVersion: '1' } })
  await prisma.refreshToken.create({ data: { userId: u.id, expiresAt: new Date(Date.now() + DAY) } })
  await prisma.passwordResetToken.create({ data: { userId: u.id, tokenHash: 'h', expiresAt: new Date(Date.now() + DAY) } })
  await prisma.crmNote.create({ data: { contactId: u.id, contactType: 'user', content: 'ligou pedindo desconto' } })
  const lead = await prisma.lead.create({ data: { email, name: 'Maria Silva', phone: '61999990000' } })
  await prisma.crmNote.create({ data: { contactId: lead.id, content: 'lead da landing' } })
  await prisma.auditLog.create({ data: { userId: u.id, action: 'payment_approved', entityType: 'subscription', entityId: '555', afterData: { plan: 'pro', amount: 39.9 }, ip: '200.1.2.3', userAgent: 'Firefox' } })
  await prisma.auditLog.create({ data: { userId: u.id, action: 'livro_caixa.entry.update', beforeData: { description: 'Venda a João' }, ip: '200.1.2.3' } })
  const req = await prisma.lgpdRequest.create({
    data: { userId: u.id, type: 'deletion', status: opts.requestStatus ?? 'pending', requestedAt: daysAgo(opts.requestedDaysAgo ?? 31) },
  })
  return { user: u, requestId: req.id, storedName, leadId: lead.id }
}

it('pedido vencido: anonimiza a conta e apaga os dados pessoais e financeiros', async () => {
  const alvo = await mkUserWithData()
  const outro = await mkUserWithData({ userStatus: 'active', requestedDaysAgo: 1 })

  const r = await lgpd.processDueDeletions()
  assert.equal(r.processed, 1)

  const u = await prisma.user.findUniqueOrThrow({ where: { id: alvo.user.id } })
  assert.equal(u.status, 'deleted')
  assert.match(u.email, /^excluido-.*@anonimizado\.invalid$/)
  for (const f of ['name', 'phone', 'city', 'company', 'cnpj', 'activity', 'meiSince', 'subscriptionExpiresAt', 'lastSeenAt'] as const) {
    assert.equal(u[f], null, f)
  }
  assert.equal(u.subscriptionPlan, 'free')
  assert.equal(await bcrypt.compare('senha-original-123', u.passwordHash), false)

  const where = { userId: alvo.user.id }
  assert.equal(await prisma.transaction.count({ where }), 0)
  assert.equal(await prisma.attachment.count({ where }), 0)
  assert.equal(await prisma.category.count({ where }), 0)
  assert.equal(await prisma.businessProfile.count({ where }), 0)
  assert.equal(await prisma.consent.count({ where }), 0)
  assert.equal(await prisma.refreshToken.count({ where }), 0)
  assert.equal(await prisma.passwordResetToken.count({ where }), 0)
  assert.equal(await prisma.crmNote.count({ where: { contactId: { in: [alvo.user.id, alvo.leadId] } } }), 0)
  assert.equal(await prisma.lead.count({ where: { email: alvo.user.email } }), 0)
  assert.equal(fs.existsSync(path.join(tmpDir, alvo.storedName)), false, 'arquivo de anexo removido do disco')

  const logs = await prisma.auditLog.findMany({ where, orderBy: { createdAt: 'asc' } })
  assert.deepEqual(logs.map(l => l.action).sort(), ['lgpd_deletion_completed', 'payment_approved'])
  for (const l of logs) { assert.equal(l.ip, null); assert.equal(l.userAgent, null) }

  const req = await prisma.lgpdRequest.findUniqueOrThrow({ where: { id: alvo.requestId } })
  assert.equal(req.status, 'completed')
  assert.ok(req.completedAt)

  // Conta de outra pessoa intacta
  const o = await prisma.user.findUniqueOrThrow({ where: { id: outro.user.id } })
  assert.equal(o.name, 'Maria Silva')
  assert.equal(await prisma.transaction.count({ where: { userId: outro.user.id } }), 1)
  assert.equal(fs.existsSync(path.join(tmpDir, outro.storedName)), true)
})

it('pedido dentro da carência de 30 dias não é executado', async () => {
  const a = await mkUserWithData({ requestedDaysAgo: 29 })
  assert.equal((await lgpd.processDueDeletions()).processed, 0)
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: a.user.id } })).name, 'Maria Silva')
})

it('pedido cancelado não é executado', async () => {
  const a = await mkUserWithData({ requestStatus: 'cancelled' })
  assert.equal((await lgpd.processDueDeletions()).processed, 0)
  assert.equal(await prisma.transaction.count({ where: { userId: a.user.id } }), 1)
})

it('conta reativada pelo suporte (status active) não é apagada mesmo com pedido pendente', async () => {
  const a = await mkUserWithData({ userStatus: 'active' })
  const r = await lgpd.processDueDeletions()
  assert.equal(r.processed, 0)
  assert.equal(r.skipped, 1)
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: a.user.id } })).name, 'Maria Silva')
})

it('rodar de novo não reprocessa nada', async () => {
  await mkUserWithData()
  assert.equal((await lgpd.processDueDeletions()).processed, 1)
  assert.equal((await lgpd.processDueDeletions()).processed, 0)
})
