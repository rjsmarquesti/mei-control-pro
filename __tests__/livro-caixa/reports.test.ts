import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildLivroReport, expensesByCategoryReport, monthlyResultReport, pendingReport, parsePeriod, revenuesReport, type ReportEntry,
} from '../../lib/livro-caixa/reports'

const d = (s: string) => new Date(`${s}T00:00:00.000Z`)
let n = 0
const e = (over: Omit<Partial<ReportEntry>, 'date'> & { date: string }): ReportEntry => ({
  id: String(++n), type: 'revenue', description: 'x', category: 'Venda', value: '100.00', status: 'completed',
  ...over, date: d(over.date),
})

// ───────────── parsePeriod ─────────────

test('parsePeriod: mês vira primeiro e último dia', () => {
  const p = parsePeriod({ month: '2026-02' })
  assert.equal(p.from.toISOString().slice(0, 10), '2026-02-01')
  assert.equal(p.to.toISOString().slice(0, 10), '2026-02-28')
  assert.equal(p.kind, 'month')
})

test('parsePeriod: ano vira 1º de janeiro a 31 de dezembro; bissexto certo', () => {
  const p = parsePeriod({ year: '2028' })
  assert.equal(p.from.toISOString().slice(0, 10), '2028-01-01')
  assert.equal(p.to.toISOString().slice(0, 10), '2028-12-31')
  assert.equal(parsePeriod({ month: '2028-02' }).to.toISOString().slice(0, 10), '2028-02-29')
})

test('parsePeriod: from/to livres; rejeita inválidos, ausentes, ambíguos e invertidos', () => {
  const p = parsePeriod({ from: '2026-03-10', to: '2026-03-20' })
  assert.equal(p.kind, 'range')
  for (const bad of [
    {}, { month: '2026-13' }, { month: '26-01' }, { year: '99' }, { year: '2026', month: '2026-01' },
    { from: '2026-03-10' }, { from: '2026-03-10', to: '2026-03-01' }, { from: '2026-02-30', to: '2026-03-01' },
    { year: '1900' }, { year: '2200' },
  ]) {
    assert.throws(() => parsePeriod(bad as any), /./, JSON.stringify(bad))
  }
})

// ───────────── livro caixa ─────────────

test('livro: saldo anterior, entradas, saídas, saldo final e saldo corrente linha a linha', () => {
  const r = buildLivroReport({
    openingBalance: '1000.00', openingBalanceDate: d('2026-01-01'),
    from: d('2026-02-01'), to: d('2026-02-28'),
    entries: [
      e({ date: '2026-01-15', value: '200.00' }), // antes do período → entra no saldo anterior
      e({ date: '2026-01-20', type: 'expense', value: '50.00' }),
      e({ date: '2026-02-03', value: '300.00', description: 'venda 1' }),
      e({ date: '2026-02-10', type: 'expense', value: '120.50', description: 'luz' }),
      e({ date: '2026-02-10', value: '10.00', description: 'troco', status: 'pending' }), // pendente não entra
      e({ date: '2026-02-11', value: '999.00', status: 'cancelled' }), // cancelado nunca entra
      e({ date: '2026-03-01', value: '500.00' }), // depois do período
    ],
  })
  assert.equal(r.summary.previousBalance, '1150.00')
  assert.equal(r.summary.revenues, '300.00')
  assert.equal(r.summary.expenses, '120.50')
  assert.equal(r.summary.finalBalance, '1329.50')
  assert.deepEqual(r.rows.map(x => [x.description, x.balanceAfter]), [['venda 1', '1450.00'], ['luz', '1329.50']])
  assert.equal(r.rows.at(-1)!.balanceAfter, r.summary.finalBalance)
})

test('livro: lançamentos anteriores à data do saldo inicial já estão dentro dele e não contam', () => {
  const r = buildLivroReport({
    openingBalance: '500.00', openingBalanceDate: d('2026-02-01'),
    from: d('2026-02-01'), to: d('2026-02-28'),
    entries: [e({ date: '2026-01-10', value: '9999.00' }), e({ date: '2026-02-02', value: '100.00' })],
  })
  assert.equal(r.summary.previousBalance, '500.00')
  assert.equal(r.summary.finalBalance, '600.00')
  assert.equal(r.rows.length, 1)
})

test('livro: ordem estável por data e depois por id numérico (10 vem depois de 9)', () => {
  const r = buildLivroReport({
    openingBalance: null, openingBalanceDate: null, from: d('2026-02-01'), to: d('2026-02-28'),
    entries: [
      e({ id: '10', date: '2026-02-05', description: 'dez' }),
      e({ id: '9', date: '2026-02-05', description: 'nove' }),
      e({ id: '3', date: '2026-02-01', description: 'primeiro' }),
    ],
  })
  assert.deepEqual(r.rows.map(x => x.description), ['primeiro', 'nove', 'dez'])
})

test('livro: sem lançamentos e sem saldo inicial tudo zera', () => {
  const r = buildLivroReport({ openingBalance: null, openingBalanceDate: null, from: d('2026-02-01'), to: d('2026-02-28'), entries: [] })
  assert.deepEqual(r.summary, { previousBalance: '0.00', revenues: '0.00', expenses: '0.00', netCash: '0.00', finalBalance: '0.00' })
  assert.deepEqual(r.rows, [])
})

test('livro: centavos exatos (sem erro de ponto flutuante)', () => {
  const r = buildLivroReport({
    openingBalance: '0', openingBalanceDate: null, from: d('2026-02-01'), to: d('2026-02-28'),
    entries: [e({ date: '2026-02-01', value: '0.10' }), e({ date: '2026-02-02', value: '0.20' })],
  })
  assert.equal(r.summary.revenues, '0.30')
  assert.equal(r.summary.finalBalance, '0.30')
})

test('livro anual: saldo anterior vem de todo o histórico antes de 1º de janeiro', () => {
  const r = buildLivroReport({
    openingBalance: null, openingBalanceDate: null, from: d('2026-01-01'), to: d('2026-12-31'),
    entries: [e({ date: '2025-12-31', value: '100.00' }), e({ date: '2026-06-01', value: '50.00' }), e({ date: '2026-12-31', type: 'expense', value: '20.00' })],
  })
  assert.equal(r.summary.previousBalance, '100.00')
  assert.equal(r.summary.finalBalance, '130.00')
})

// ───────────── despesas por categoria ─────────────

test('despesas por categoria: usa competência, ordena por valor e calcula percentuais', () => {
  const r = expensesByCategoryReport(
    [
      e({ type: 'expense', date: '2026-01-31', competence: d('2026-02-01'), category: 'Aluguel', value: '300.00' }), // competência fev
      e({ type: 'expense', date: '2026-02-10', category: 'Energia', value: '100.00' }),
      e({ type: 'expense', date: '2026-02-12', category: 'Energia', value: '100.00', status: 'pending' }), // pendente conta
      e({ type: 'expense', date: '2026-02-12', category: 'Taxas', value: '600.00', status: 'cancelled' }), // cancelado não
      e({ type: 'revenue', date: '2026-02-12', category: 'Venda', value: '999.00' }), // receita não
      e({ type: 'expense', date: '2026-03-01', category: 'Energia', value: '77.00' }), // fora do período
    ],
    d('2026-02-01'), d('2026-02-28'),
  )
  assert.deepEqual(r.items.map(x => [x.category, x.total, x.percent]), [['Aluguel', '300.00', 60], ['Energia', '200.00', 40]])
  assert.equal(r.total, '500.00')
})

test('despesas por categoria: sem despesas devolve lista vazia e total zero (sem dividir por zero)', () => {
  const r = expensesByCategoryReport([e({ date: '2026-02-01' })], d('2026-02-01'), d('2026-02-28'))
  assert.deepEqual(r.items, [])
  assert.equal(r.total, '0.00')
})

// ───────────── resultado mensal ─────────────

test('resultado mensal: 12 meses por competência e totais batem com a soma dos meses', () => {
  const r = monthlyResultReport([
    e({ date: '2026-01-31', competence: d('2026-02-01'), value: '100.00' }),
    e({ date: '2026-03-10', value: '50.00' }),
    e({ date: '2026-03-11', type: 'expense', value: '20.00', status: 'pending' }),
    e({ date: '2026-03-12', type: 'expense', value: '99.00', status: 'cancelled' }),
    e({ date: '2025-12-31', value: '1000.00' }), // outro ano
  ], 2026)
  assert.equal(r.months.length, 12)
  assert.deepEqual(r.months[0], { month: '2026-01', revenues: '0.00', expenses: '0.00', result: '0.00' })
  assert.deepEqual(r.months[1], { month: '2026-02', revenues: '100.00', expenses: '0.00', result: '100.00' })
  assert.deepEqual(r.months[2], { month: '2026-03', revenues: '50.00', expenses: '20.00', result: '30.00' })
  assert.deepEqual(r.totals, { revenues: '150.00', expenses: '20.00', result: '130.00' })
})

// ───────────── pendentes ─────────────

test('pendentes: só pending, ordenado por data, marca atrasados e soma separado por tipo', () => {
  const r = pendingReport([
    e({ date: '2026-03-10', value: '40.00', description: 'futuro' }),
    e({ date: '2026-02-01', value: '70.00', status: 'pending', description: 'atrasado receber' }),
    e({ date: '2026-02-05', type: 'expense', value: '30.00', status: 'pending', description: 'atrasado pagar' }),
    e({ date: '2026-03-15', type: 'expense', value: '10.00', status: 'pending', description: 'a vencer' }),
    e({ date: '2026-02-01', value: '5.00', status: 'cancelled' }),
    e({ date: '2026-02-01', value: '5.00', status: 'completed' }),
  ], '2026-03-01')
  assert.deepEqual(r.rows.map(x => [x.description, x.overdue]), [['atrasado receber', true], ['atrasado pagar', true], ['a vencer', false]])
  assert.deepEqual(r.totals, { revenues: '70.00', expenses: '40.00', overdueRevenues: '70.00', overdueExpenses: '30.00' })
})

test('pendentes: vencendo hoje não é atrasado', () => {
  const r = pendingReport([e({ date: '2026-03-01', status: 'pending' })], '2026-03-01')
  assert.equal(r.rows[0].overdue, false)
})

// ───────────── receitas por período ─────────────

test('receitas: só entradas recebidas (completed) dentro do período, por data de recebimento', () => {
  const r = revenuesReport([
    e({ date: '2026-02-03', value: '300.00', description: 'venda 1' }),
    e({ date: '2026-02-01', value: '10.50', description: 'venda 0' }),
    e({ date: '2026-02-04', value: '40.00', status: 'pending' }), // a receber: fora
    e({ date: '2026-02-05', value: '40.00', status: 'cancelled' }),
    e({ date: '2026-02-06', type: 'expense', value: '40.00' }),
    e({ date: '2026-03-01', value: '77.00' }), // fora do período
  ], d('2026-02-01'), d('2026-02-28'))
  assert.deepEqual(r.rows.map(x => [x.description, x.value]), [['venda 0', '10.50'], ['venda 1', '300.00']])
  assert.equal(r.total, '310.50')
})
