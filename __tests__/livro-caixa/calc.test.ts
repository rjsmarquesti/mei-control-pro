import { test } from 'node:test'
import assert from 'node:assert/strict'
import { summarizePeriod, resultByCompetence, annualRevenue, limitStatus, type CashEntry } from '../../lib/livro-caixa/calc'
import { parseDateOnly as d } from '../../lib/livro-caixa/dates'

function e(type: 'revenue' | 'expense', value: string, date: string, extra: Partial<CashEntry> = {}): CashEntry {
  return { type, value, date: d(date), status: 'completed', competence: null, ...extra }
}

const OPENING = { openingBalance: '100.00', openingBalanceDate: d('2026-01-01') }

const JAN_FEV: CashEntry[] = [
  e('revenue', '500.00', '2026-01-10'),
  e('expense', '200.00', '2026-01-15'),
  e('revenue', '300.00', '2026-02-05'),
]

test('saldo inicial do período = saldo final do período anterior', () => {
  const jan = summarizePeriod({ ...OPENING, entries: JAN_FEV, from: d('2026-01-01'), to: d('2026-01-31') })
  assert.equal(jan.previousBalance.toFixed(2), '100.00')
  assert.equal(jan.revenues.toFixed(2), '500.00')
  assert.equal(jan.expenses.toFixed(2), '200.00')
  assert.equal(jan.finalBalance.toFixed(2), '400.00')

  const fev = summarizePeriod({ ...OPENING, entries: JAN_FEV, from: d('2026-02-01'), to: d('2026-02-28') })
  assert.equal(fev.previousBalance.toFixed(2), jan.finalBalance.toFixed(2))
  assert.equal(fev.finalBalance.toFixed(2), '700.00')
})

test('pendentes não entram no saldo, mas aparecem separados', () => {
  const entries = [
    ...JAN_FEV,
    e('revenue', '1000.00', '2026-02-10', { status: 'pending' }),
    e('expense', '50.00', '2026-02-11', { status: 'pending' }),
  ]
  const fev = summarizePeriod({ ...OPENING, entries, from: d('2026-02-01'), to: d('2026-02-28') })
  assert.equal(fev.finalBalance.toFixed(2), '700.00')
  assert.equal(fev.pendingRevenues.toFixed(2), '1000.00')
  assert.equal(fev.pendingExpenses.toFixed(2), '50.00')
})

test('cancelados são ignorados em tudo', () => {
  const entries = [...JAN_FEV, e('revenue', '9999.00', '2026-02-10', { status: 'cancelled' })]
  const fev = summarizePeriod({ ...OPENING, entries, from: d('2026-02-01'), to: d('2026-02-28') })
  assert.equal(fev.finalBalance.toFixed(2), '700.00')
  assert.equal(fev.pendingRevenues.toFixed(2), '0.00')
})

test('movimentos anteriores à data do saldo inicial já estão dentro dele e são ignorados', () => {
  const entries = [e('revenue', '777.00', '2025-12-20'), ...JAN_FEV]
  const jan = summarizePeriod({ ...OPENING, entries, from: d('2026-01-01'), to: d('2026-01-31') })
  assert.equal(jan.previousBalance.toFixed(2), '100.00')
})

test('sem saldo inicial cadastrado, parte de zero', () => {
  const jan = summarizePeriod({ openingBalance: null, openingBalanceDate: null, entries: JAN_FEV, from: d('2026-01-01'), to: d('2026-01-31') })
  assert.equal(jan.previousBalance.toFixed(2), '0.00')
  assert.equal(jan.finalBalance.toFixed(2), '300.00')
})

test('saldo pode ficar negativo e continua exato em centavos', () => {
  const entries = [e('expense', '0.10', '2026-01-02'), e('expense', '0.20', '2026-01-03')]
  const r = summarizePeriod({ openingBalance: null, openingBalanceDate: null, entries, from: d('2026-01-01'), to: d('2026-01-31') })
  assert.equal(r.finalBalance.toFixed(2), '-0.30')
})

test('limites do período são inclusivos', () => {
  const entries = [e('revenue', '10.00', '2026-02-01'), e('revenue', '20.00', '2026-02-28'), e('revenue', '40.00', '2026-03-01')]
  const fev = summarizePeriod({ openingBalance: null, openingBalanceDate: null, entries, from: d('2026-02-01'), to: d('2026-02-28') })
  assert.equal(fev.revenues.toFixed(2), '30.00')
  assert.equal(fev.finalBalance.toFixed(2), '30.00')
})

test('competência x pagamento: receita paga em fevereiro de serviço de janeiro', () => {
  const entries = [e('revenue', '800.00', '2026-02-02', { competence: d('2026-01-01') })]
  const caixaFev = summarizePeriod({ openingBalance: null, openingBalanceDate: null, entries, from: d('2026-02-01'), to: d('2026-02-28') })
  assert.equal(caixaFev.revenues.toFixed(2), '800.00')
  const resultadoJan = resultByCompetence(entries, d('2026-01-01'), d('2026-01-31'))
  assert.equal(resultadoJan.revenues.toFixed(2), '800.00')
  const resultadoFev = resultByCompetence(entries, d('2026-02-01'), d('2026-02-28'))
  assert.equal(resultadoFev.revenues.toFixed(2), '0.00')
})

test('sem competência informada, vale o mês da data', () => {
  const entries = [e('expense', '60.00', '2026-03-20')]
  const r = resultByCompetence(entries, d('2026-03-01'), d('2026-03-31'))
  assert.equal(r.expenses.toFixed(2), '60.00')
  assert.equal(r.result.toFixed(2), '-60.00')
})

test('faturamento anual: por competência, inclui pendentes, exclui cancelados e outros anos', () => {
  const entries = [
    e('revenue', '1000.00', '2026-01-10'),
    e('revenue', '500.00', '2026-12-30', { status: 'pending' }),
    e('revenue', '999.00', '2026-06-01', { status: 'cancelled' }),
    e('revenue', '2000.00', '2025-12-31'),
    e('revenue', '300.00', '2026-01-02', { competence: d('2025-12-01') }), // competência 2025
    e('expense', '400.00', '2026-02-01'),
  ]
  assert.equal(annualRevenue(entries, 2026).toFixed(2), '1500.00')
})

test('limitStatus: faixas de alerta e estouro', () => {
  assert.deepEqual(limitStatus('0', '81000'), { percent: 0, level: 'ok' })
  assert.equal(limitStatus('60749.99', '81000').level, 'ok')
  assert.equal(limitStatus('60750', '81000').level, 'attention') // 75%
  assert.equal(limitStatus('72900', '81000').level, 'critical') // 90%
  assert.equal(limitStatus('81000', '81000').level, 'critical') // exatamente 100% ainda não estourou
  assert.equal(limitStatus('81000.01', '81000').level, 'exceeded')
  assert.equal(limitStatus('50000', '81000').percent, 61.73)
})

test('limitStatus sem limite configurado não inventa percentual', () => {
  assert.deepEqual(limitStatus('1000', null), { percent: null, level: 'unset' })
  assert.deepEqual(limitStatus('1000', '0'), { percent: null, level: 'unset' })
})
