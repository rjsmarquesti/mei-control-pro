/**
 * Executa os pedidos de exclusão LGPD vencidos (carência informada ao cliente em
 * app/api/lgpd/delete/route.ts — manter os dois prazos iguais).
 *
 * Anonimiza em vez de apagar a linha do usuário: some tudo que identifica a pessoa e
 * todos os dados financeiros dela; ficam só o registro dos pagamentos recebidos e o
 * comprovante da exclusão (retenção por obrigação legal, art. 16 da LGPD), sem IP.
 */
import { randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import bcrypt from 'bcryptjs'
import { prisma } from '@/lib/prisma'
import { getAttachmentsDir, resolveInside } from '@/lib/livro-caixa/attachments'

export const LGPD_DELETION_GRACE_DAYS = 30
const DAY_MS = 86_400_000

/** Ações de auditoria mantidas após a anonimização (sem IP nem user agent). */
const RETAINED_AUDIT_ACTIONS = ['payment_approved', 'payment_reversed', 'lgpd_deletion_request', 'lgpd_deletion_completed']

export async function processDueDeletions(now: Date = new Date()): Promise<{ processed: number; skipped: number }> {
  const cutoff = new Date(now.getTime() - LGPD_DELETION_GRACE_DAYS * DAY_MS)
  const due = await prisma.lgpdRequest.findMany({
    where: { type: 'deletion', status: 'pending', requestedAt: { lte: cutoff } },
    select: { id: true, userId: true },
    orderBy: { requestedAt: 'asc' },
  })

  let processed = 0
  let skipped = 0
  for (const req of due) {
    const user = await prisma.user.findUnique({ where: { id: req.userId }, select: { status: true } })
    // Conta reativada pelo suporte: o pedido fica pendente para revisão humana, nunca apagamos.
    if (!user || user.status !== 'deletion_requested') { skipped++; continue }
    await anonymizeUser(req.userId, req.id, now)
    processed++
  }
  return { processed, skipped }
}

async function anonymizeUser(userId: string, requestId: string, now: Date) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } })
  const attachments = await prisma.attachment.findMany({ where: { userId }, select: { storedName: true } })
  const leads = await prisma.lead.findMany({ where: { email: user.email }, select: { id: true } })
  const unusablePassword = await bcrypt.hash(randomBytes(32).toString('hex'), 10)

  await prisma.$transaction(async tx => {
    const where = { userId }
    await tx.attachment.deleteMany({ where })
    await tx.transaction.deleteMany({ where })
    await tx.recurrence.deleteMany({ where })
    await tx.category.deleteMany({ where })
    await tx.businessProfile.deleteMany({ where })
    await tx.dasPayment.deleteMany({ where })
    await tx.mapLead.deleteMany({ where })
    await tx.consent.deleteMany({ where })
    await tx.refreshToken.deleteMany({ where })
    await tx.passwordResetToken.deleteMany({ where })
    await tx.crmNote.deleteMany({ where: { contactId: { in: [userId, ...leads.map(l => l.id)] } } })
    await tx.lead.deleteMany({ where: { id: { in: leads.map(l => l.id) } } })
    await tx.auditLog.deleteMany({ where: { userId, action: { notIn: RETAINED_AUDIT_ACTIONS } } })
    await tx.auditLog.updateMany({ where, data: { ip: null, userAgent: null } })
    await tx.user.update({
      where: { id: userId },
      data: {
        email: `excluido-${userId}@anonimizado.invalid`,
        passwordHash: unusablePassword,
        name: null, phone: null, city: null, company: null, cnpj: null, activity: null, meiSince: null,
        status: 'deleted', subscriptionPlan: 'free', subscriptionExpiresAt: null, isTrial: false,
        lastSeenAt: null, trialStartedAt: null, trialActivatedAt: null, emailConfirmedAt: null, lifecycleNotified: {},
      },
    })
    await tx.lgpdRequest.update({
      where: { id: requestId },
      data: { status: 'completed', completedAt: now, notes: `Dados anonimizados em ${now.toISOString().slice(0, 10)}` },
    })
    await tx.auditLog.create({
      data: { userId, action: 'lgpd_deletion_completed', entityType: 'user_data', entityId: userId, afterData: { completed_at: now.toISOString() } },
    })
  })

  // Arquivos só depois do banco confirmado; falha aqui não desfaz a anonimização, mas é registrada.
  const dir = getAttachmentsDir()
  if (!dir) return
  for (const a of attachments) {
    try {
      await fs.rm(resolveInside(dir, a.storedName), { force: true })
    } catch (err) {
      console.error('[lgpd] falha ao remover anexo:', err instanceof Error ? err.name : 'erro')
    }
  }
}

const SCHEDULE_INTERVAL_MS = 6 * 60 * 60 * 1000
let schedulerStarted = false

/** Chamado por instrumentation.ts ao subir o servidor (instância única); não roda no build. */
export function startDeletionScheduler() {
  if (schedulerStarted || process.env.NODE_ENV !== 'production' || process.env.NEXT_PHASE === 'phase-production-build') return
  schedulerStarted = true
  const run = () =>
    processDueDeletions()
      .then(r => { if (r.processed || r.skipped) console.log(`[lgpd] exclusões executadas: ${r.processed}, aguardando revisão: ${r.skipped}`) })
      .catch(err => console.error('[lgpd] falha ao processar exclusões:', err instanceof Error ? err.name : 'erro'))
  setTimeout(run, 60_000).unref()
  setInterval(run, SCHEDULE_INTERVAL_MS).unref()
}
