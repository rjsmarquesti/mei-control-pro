import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseMoney, parseSignedMoney, formatBRL, sumMoney, MAX_MONEY } from '../../lib/livro-caixa/money'

test('parseMoney aceita formatos brasileiros e ponto decimal', () => {
  assert.equal(parseMoney('1.234,56').toFixed(2), '1234.56')
  assert.equal(parseMoney('R$ 10,5').toFixed(2), '10.50')
  assert.equal(parseMoney('1234.56').toFixed(2), '1234.56')
  assert.equal(parseMoney('1.234').toFixed(2), '1234.00') // 3 dígitos após o ponto = milhar
  assert.equal(parseMoney(10).toFixed(2), '10.00')
  assert.equal(parseMoney(10.25).toFixed(2), '10.25')
})

test('parseMoney rejeita entradas inválidas, zero, negativo e mais de 2 casas', () => {
  for (const bad of ['', '  ', 'abc', '-5', '0', '0,00', '10,999', NaN, Infinity, -1, 0, 1.005, null, undefined, {}, []]) {
    assert.throws(() => parseMoney(bad as any), /./, `deveria rejeitar ${String(bad)}`)
  }
})

test('parseMoney respeita o teto de Decimal(10,2)', () => {
  assert.equal(parseMoney(MAX_MONEY).toFixed(2), '99999999.99')
  assert.throws(() => parseMoney('100000000,00'))
})

test('soma de centavos não sofre erro de ponto flutuante', () => {
  assert.notEqual(0.1 + 0.2, 0.3) // premissa: float erra
  assert.equal(sumMoney(['0.10', '0.20']).toFixed(2), '0.30')
  assert.equal(sumMoney([]).toFixed(2), '0.00')
  assert.equal(sumMoney(Array(1000).fill('0.01')).toFixed(2), '10.00')
})

test('parseSignedMoney aceita zero e negativo (saldo inicial) mas mantém as outras regras', () => {
  assert.equal(parseSignedMoney('-10,50').toFixed(2), '-10.50')
  assert.equal(parseSignedMoney('0').toFixed(2), '0.00')
  assert.equal(parseSignedMoney(250).toFixed(2), '250.00')
  for (const bad of ['abc', '', '1,234', NaN, null, '100000000', '-100000000']) {
    assert.throws(() => parseSignedMoney(bad as any), /./, `deveria rejeitar ${String(bad)}`)
  }
})

test('formatBRL formata em real brasileiro', () => {
  assert.equal(formatBRL('1234.5').replace(/ /g, ' '), 'R$ 1.234,50')
  assert.equal(formatBRL('0').replace(/ /g, ' '), 'R$ 0,00')
  assert.equal(formatBRL('-10').replace(/ /g, ' '), '-R$ 10,00')
})
