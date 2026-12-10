import { test } from 'node:test'
import assert from 'node:assert/strict'
import { toCsv, parseCsv, type CsvColumn } from '../../lib/livro-caixa/csv'

const COLS: CsvColumn[] = [
  { key: 'date', header: 'Data', kind: 'date' },
  { key: 'description', header: 'Descrição', kind: 'text' },
  { key: 'value', header: 'Valor', kind: 'money' },
]

test('toCsv: BOM, separador ; e quebra CRLF para abrir certo no Excel pt-BR', () => {
  const out = toCsv(COLS, [{ date: '2026-09-05', description: 'Venda', value: '1234.5' }])
  assert.ok(out.startsWith('﻿'))
  assert.equal(out.slice(1), 'Data;Descrição;Valor\r\n05/09/2026;Venda;1234,50\r\n')
})

test('toCsv: escapa aspas, ponto e vírgula e quebra de linha', () => {
  const out = toCsv(COLS, [{ date: '2026-01-02', description: 'Ana "Bê"; ok\nlinha 2', value: '10' }])
  assert.ok(out.includes('"Ana ""Bê""; ok\nlinha 2"'))
})

test('toCsv: neutraliza injeção de fórmula em campos de texto', () => {
  for (const evil of ['=HYPERLINK("http://x")', '+1+1', '-2+3', '@SUM(A1)', '\t=1', '\r=1']) {
    const out = toCsv(COLS, [{ date: '2026-01-02', description: evil, value: '1' }])
    const cell = parseCsv(out)[1][1]
    assert.ok(cell.startsWith("'"), `não neutralizou: ${JSON.stringify(evil)} → ${JSON.stringify(cell)}`)
  }
})

test('toCsv: valor negativo numérico NÃO recebe apóstrofo', () => {
  const out = toCsv(COLS, [{ date: '2026-01-02', description: 'x', value: '-10' }])
  assert.equal(parseCsv(out)[1][2], '-10,00')
})

test('parseCsv: lê o que toCsv escreve (ida e volta) e remove o apóstrofo de proteção', () => {
  const rows = [{ date: '2026-01-02', description: '=cmd', value: '10' }, { date: '2026-01-03', description: 'normal; com "aspas"', value: '2.5' }]
  const parsed = parseCsv(toCsv(COLS, rows), { unprotect: true })
  assert.deepEqual(parsed[0], ['Data', 'Descrição', 'Valor'])
  assert.equal(parsed[1][1], '=cmd')
  assert.equal(parsed[2][1], 'normal; com "aspas"')
})

test('parseCsv aceita vírgula como separador e linhas vazias finais', () => {
  assert.deepEqual(parseCsv('a,b\n1,2\n\n'), [['a', 'b'], ['1', '2']])
})
