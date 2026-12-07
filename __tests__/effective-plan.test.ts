import { test } from 'node:test'
import assert from 'node:assert/strict'
import { effectivePlan, paidNotExpiredWhere, PAID_GRACE_DAYS } from '../lib/effective-plan'

const NOW = new Date('2026-12-07T12:00:00Z')
const DAY = 86_400_000
const ago = (days: number) => new Date(NOW.getTime() - days * DAY)

test('plano free continua free', () => {
  assert.equal(effectivePlan({ subscriptionPlan: 'free', subscriptionExpiresAt: null }, NOW), 'free')
})

test('plano pago sem data de vencimento vale (contas criadas pelo admin)', () => {
  assert.equal(effectivePlan({ subscriptionPlan: 'premium', subscriptionExpiresAt: null }, NOW), 'premium')
})

test('plano pago dentro da validade vale', () => {
  assert.equal(effectivePlan({ subscriptionPlan: 'pro', subscriptionExpiresAt: ago(-10) }, NOW), 'pro')
})

test(`plano pago vencido há menos de ${PAID_GRACE_DAYS} dias ainda vale (tolerância)`, () => {
  assert.equal(effectivePlan({ subscriptionPlan: 'pro', subscriptionExpiresAt: ago(2) }, NOW), 'pro')
})

test(`plano pago vencido há mais de ${PAID_GRACE_DAYS} dias vira free`, () => {
  assert.equal(effectivePlan({ subscriptionPlan: 'pro', subscriptionExpiresAt: ago(4) }, NOW), 'free')
  assert.equal(effectivePlan({ subscriptionPlan: 'basic', subscriptionExpiresAt: ago(400) }, NOW), 'free')
})

test('teste grátis não tem tolerância: venceu, vira free', () => {
  const oneMinuteAgo = new Date(NOW.getTime() - 60_000)
  assert.equal(effectivePlan({ subscriptionPlan: 'premium', subscriptionExpiresAt: oneMinuteAgo, isTrial: true }, NOW), 'free')
  assert.equal(effectivePlan({ subscriptionPlan: 'premium', subscriptionExpiresAt: ago(-5), isTrial: true }, NOW), 'premium')
})

test('status trial_expired é sempre free', () => {
  assert.equal(effectivePlan({ subscriptionPlan: 'premium', subscriptionExpiresAt: null, status: 'trial_expired' }, NOW), 'free')
})

test('paidNotExpiredWhere usa o mesmo corte da tolerância', () => {
  const w = paidNotExpiredWhere(NOW)
  assert.deepEqual(w, {
    OR: [
      { subscriptionExpiresAt: null },
      { subscriptionExpiresAt: { gte: ago(PAID_GRACE_DAYS) } },
    ],
  })
})
