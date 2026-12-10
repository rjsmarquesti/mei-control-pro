import { test } from 'node:test'
import assert from 'node:assert/strict'
import { todaySP, parseDateOnly, formatDateBR, competenceOf, monthRange, toISODate } from '../../lib/livro-caixa/dates'

test('todaySP usa America/Sao_Paulo, não UTC', () => {
  assert.equal(todaySP(new Date('2026-12-07T02:30:00Z')), '2026-12-06') // 23:30 em SP
  assert.equal(todaySP(new Date('2026-12-07T03:00:00Z')), '2026-12-07') // 00:00 em SP
})

test('parseDateOnly valida a data real e devolve meia-noite UTC', () => {
  assert.equal(parseDateOnly('2026-02-28').toISOString(), '2026-02-28T00:00:00.000Z')
  for (const bad of ['2026-02-30', '2026-13-01', '2026-1-1', '05/09/2026', '', 'abc', '2026-02-28T10:00:00Z']) {
    assert.throws(() => parseDateOnly(bad), /./, `deveria rejeitar ${bad}`)
  }
})

test('formatDateBR não desloca o dia (regressão AP-020)', () => {
  assert.equal(formatDateBR(new Date('2026-09-05T00:00:00.000Z')), '05/09/2026')
  assert.equal(formatDateBR('2026-09-05'), '05/09/2026')
})

test('toISODate é o inverso de parseDateOnly', () => {
  assert.equal(toISODate(parseDateOnly('2026-09-05')), '2026-09-05')
})

test('competenceOf devolve o primeiro dia do mês', () => {
  assert.equal(competenceOf(parseDateOnly('2026-03-17')).toISOString(), '2026-03-01T00:00:00.000Z')
})

test('monthRange cobre meses curtos e ano bissexto', () => {
  const fev = monthRange(2026, 2)
  assert.equal(toISODate(fev.from), '2026-02-01')
  assert.equal(toISODate(fev.to), '2026-02-28')
  assert.equal(toISODate(monthRange(2028, 2).to), '2028-02-29')
  assert.equal(toISODate(monthRange(2026, 12).to), '2026-12-31')
  assert.throws(() => monthRange(2026, 13))
})
