/**
 * Estorno (refunded) e chargeback (charged_back) do Mercado Pago.
 * Só rebaixa se o pagamento revertido for o que liberou o plano atual: estornar um
 * pagamento antigo não pode derrubar uma renovação mais recente já paga.
 */
import { prisma } from '@/lib/prisma'
import { logSecurityEvent } from '@/lib/audit'

export const REVERSAL_STATUSES = new Set(['refunded', 'charged_back'])

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface ReversedPayment {
  id?: number | string
  status?: string
  external_reference?: string | null
}

export type ReversalResult = 'downgraded' | 'ignored_old_payment' | 'invalid_reference'

export async function applyPaymentReversal(payment: ReversedPayment): Promise<ReversalResult> {
  const [userId] = (payment.external_reference ?? '').split('|')
  if (!userId || !UUID_RE.test(userId)) return 'invalid_reference'
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { subscriptionPlan: true, subscriptionExpiresAt: true } })
  if (!user) return 'invalid_reference'

  const paymentId = String(payment.id)
  const latestApproved = await prisma.auditLog.findFirst({
    where: { userId, action: 'payment_approved' },
    orderBy: { createdAt: 'desc' },
    select: { entityId: true },
  })
  const isCurrent = !latestApproved || latestApproved.entityId === paymentId

  if (isCurrent) {
    await prisma.user.update({ where: { id: userId }, data: { subscriptionPlan: 'free', subscriptionExpiresAt: null } })
  }
  await logSecurityEvent({
    userId,
    action: 'payment_reversed',
    entity_type: 'subscription',
    entity_id: paymentId,
    before_data: { plan: user.subscriptionPlan, expires_at: user.subscriptionExpiresAt?.toISOString() ?? null },
    after_data: { mp_status: payment.status ?? null, downgraded: isCurrent },
  })
  return isCurrent ? 'downgraded' : 'ignored_old_payment'
}
