import { test } from 'node:test'
import assert from 'node:assert/strict'
import { occurrenceDates, missingOccurrences, MAX_OCCURRENCES } from '../../lib/livro-caixa/recurrence'

test('mensal ancorado no dia 31 não "desliza" nos meses curtos', () => {
  const r = occurrenceDates({ frequency: 'monthly', startDate: '2026-01-31', endDate: null, from: '2026-01-01', to: '2026-05-31' })
  assert.deepEqual(r, ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31'])
})

test('semanal soma 7 dias', () => {
  const r = occurrenceDates({ frequency: 'weekly', startDate: '2026-01-05', endDate: null, from: '2026-01-01', to: '2026-01-31' })
  assert.deepEqual(r, ['2026-01-05', '2026-01-12', '2026-01-19', '2026-01-26'])
})

test('anual com 29/02 cai em 28/02 nos anos comuns', () => {
  const r = occurrenceDates({ frequency: 'yearly', startDate: '2024-02-29', endDate: null, from: '2024-01-01', to: '2028-12-31' })
  assert.deepEqual(r, ['2024-02-29', '2025-02-28', '2026-02-28', '2027-02-28', '2028-02-29'])
})

test('data final é inclusiva e a janela from/to recorta', () => {
  const r = occurrenceDates({ frequency: 'monthly', startDate: '2026-01-10', endDate: '2026-04-10', from: '2026-02-01', to: '2026-12-31' })
  assert.deepEqual(r, ['2026-02-10', '2026-03-10', '2026-04-10'])
})

test('nada antes da data inicial', () => {
  const r = occurrenceDates({ frequency: 'monthly', startDate: '2026-06-15', endDate: null, from: '2026-01-01', to: '2026-07-31' })
  assert.deepEqual(r, ['2026-06-15', '2026-07-15'])
})

test('missingOccurrences só devolve o que ainda não foi gerado (idempotente)', () => {
  const base = { frequency: 'monthly' as const, startDate: '2026-01-10', endDate: null, status: 'active' as const, upTo: '2026-03-31' }
  const first = missingOccurrences({ ...base, existing: [] })
  assert.deepEqual(first, ['2026-01-10', '2026-02-10', '2026-03-10'])
  const second = missingOccurrences({ ...base, existing: first })
  assert.deepEqual(second, [])
  const partial = missingOccurrences({ ...base, existing: ['2026-02-10'] })
  assert.deepEqual(partial, ['2026-01-10', '2026-03-10'])
})

test('recorrência pausada ou cancelada não gera nada', () => {
  for (const status of ['paused', 'cancelled'] as const) {
    assert.deepEqual(missingOccurrences({ frequency: 'monthly', startDate: '2026-01-10', endDate: null, status, upTo: '2026-12-31', existing: [] }), [])
  }
})

test('trava de segurança contra geração em massa', () => {
  const r = missingOccurrences({ frequency: 'weekly', startDate: '1990-01-01', endDate: null, status: 'active', upTo: '2026-12-31', existing: [] })
  assert.equal(r.length, MAX_OCCURRENCES)
})

test('entradas inválidas são rejeitadas', () => {
  assert.throws(() => occurrenceDates({ frequency: 'daily' as any, startDate: '2026-01-01', endDate: null, from: '2026-01-01', to: '2026-01-31' }))
  assert.throws(() => occurrenceDates({ frequency: 'monthly', startDate: '2026-02-30', endDate: null, from: '2026-01-01', to: '2026-01-31' }))
  assert.throws(() => occurrenceDates({ frequency: 'monthly', startDate: '2026-03-01', endDate: '2026-02-01', from: '2026-01-01', to: '2026-12-31' }))
})
