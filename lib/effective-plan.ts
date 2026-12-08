/**
 * Plano que vale AGORA, calculado na leitura a partir do vencimento.
 * Não depende de nenhum cron rebaixar o usuário: se o agendamento do n8n parar,
 * o plano vencido continua sendo tratado como free.
 */
export const PAID_GRACE_DAYS = 3
const DAY_MS = 86_400_000

export interface PlanFields {
  subscriptionPlan: string | null
  subscriptionExpiresAt: Date | null
  isTrial?: boolean | null
  status?: string | null
}

export function effectivePlan(u: PlanFields, now: Date = new Date()): string {
  const plan = u.subscriptionPlan ?? 'free'
  if (plan === 'free' || u.status === 'trial_expired') return 'free'
  const expires = u.subscriptionExpiresAt
  if (!expires) return plan
  // Tolerância só para plano pago (renovação por Pix/boleto ainda em confirmação); teste grátis corta na hora.
  const grace = u.isTrial ? 0 : PAID_GRACE_DAYS * DAY_MS
  return expires.getTime() + grace < now.getTime() ? 'free' : plan
}

/** Filtro Prisma equivalente: assinatura sem vencimento ou ainda dentro da tolerância. */
export function paidNotExpiredWhere(now: Date = new Date()) {
  return {
    OR: [
      { subscriptionExpiresAt: null },
      { subscriptionExpiresAt: { gte: new Date(now.getTime() - PAID_GRACE_DAYS * DAY_MS) } },
    ],
  }
}
