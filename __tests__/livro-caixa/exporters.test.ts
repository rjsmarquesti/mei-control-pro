import { test } from 'node:test'
import assert from 'node:assert/strict'
import ExcelJS from 'exceljs'
import { PDFDocument } from 'pdf-lib'
import {
  DISCLAIMER, exportFileName, livroToCsv, livroToPdf, livroToXlsx, pdfSafeText, periodLabel, type ExportMeta,
} from '../../lib/livro-caixa/exporters'
import { buildLivroReport, type ReportEntry } from '../../lib/livro-caixa/reports'
import { parseCsv } from '../../lib/livro-caixa/csv'

const d = (s: string) => new Date(`${s}T00:00:00.000Z`)
let n = 0
const e = (over: Omit<Partial<ReportEntry>, 'date'> & { date: string }): ReportEntry => ({
  id: String(++n), type: 'revenue', description: 'x', category: 'Venda', value: '100.00', status: 'completed', ...over, date: d(over.date),
})

const report = buildLivroReport({
  openingBalance: '1000.00', openingBalanceDate: null, from: d('2026-02-01'), to: d('2026-02-28'),
  entries: [
    e({ date: '2026-01-10', value: '150.00' }),
    e({ date: '2026-02-03', value: '300.00', description: 'Venda 1', counterparty: 'Cliente A', paymentMethod: 'pix', documentNumber: 'NF-1' }),
    e({ date: '2026-02-10', type: 'expense', value: '120.50', description: '=HYPERLINK("http://mal")', category: 'Energia' }),
  ],
})
const meta: ExportMeta = {
  businessName: 'Doces da Ana',
  period: { kind: 'month', from: d('2026-02-01'), to: d('2026-02-28') },
  generatedAt: '07/12/2026 10:30',
  truncated: false,
}

// ───────────── rótulos ─────────────

test('periodLabel e exportFileName para mês, ano e intervalo', () => {
  assert.equal(periodLabel(meta.period), 'Fevereiro de 2026')
  assert.equal(periodLabel({ kind: 'year', from: d('2026-01-01'), to: d('2026-12-31') }), 'Ano de 2026')
  assert.equal(periodLabel({ kind: 'range', from: d('2026-03-10'), to: d('2026-03-20') }), '10/03/2026 a 20/03/2026')
  assert.equal(exportFileName(meta.period, 'csv'), 'livro-caixa-2026-02.csv')
  assert.equal(exportFileName({ kind: 'year', from: d('2026-01-01'), to: d('2026-12-31') }, 'xlsx'), 'livro-caixa-2026.xlsx')
  assert.equal(exportFileName({ kind: 'range', from: d('2026-03-10'), to: d('2026-03-20') }, 'pdf'), 'livro-caixa-2026-03-10_2026-03-20.pdf')
})

// ───────────── CSV ─────────────

test('CSV: BOM, ; , saldo anterior, entradas/saídas em colunas próprias, saldo corrente e saldo final', () => {
  const csv = livroToCsv(report, meta)
  assert.ok(csv.startsWith('﻿'))
  const rows = parseCsv(csv)
  assert.deepEqual(rows[0], ['Data', 'Descrição', 'Categoria', 'Forma de pagamento', 'Cliente/Fornecedor', 'Nº documento', 'Entrada', 'Saída', 'Saldo'])
  assert.deepEqual(rows[1], ['01/02/2026', 'Saldo anterior', '', '', '', '', '', '', '1150,00'])
  assert.deepEqual(rows[2], ['03/02/2026', 'Venda 1', 'Venda', 'pix', 'Cliente A', 'NF-1', '300,00', '', '1450,00'])
  assert.equal(rows[3][7], '120,50')
  assert.equal(rows[3][6], '')
  assert.deepEqual(rows.at(-1), ['28/02/2026', 'Saldo final', '', '', '', '', '300,00', '120,50', '1329,50'])
})

test('CSV: texto que viraria fórmula no Excel sai protegido com apóstrofo', () => {
  const rows = parseCsv(livroToCsv(report, meta))
  assert.equal(rows[3][1], `'=HYPERLINK("http://mal")`)
})

// ───────────── XLSX ─────────────

async function readXlsx(buf: Buffer) {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(buf as any)
  return wb.worksheets[0]
}

test('XLSX: cabeçalho com empresa/período, valores numéricos, saldo final e aviso legal', async () => {
  const buf = await livroToXlsx(report, meta)
  assert.equal(buf.subarray(0, 2).toString(), 'PK') // é um zip (formato xlsx)
  const ws = await readXlsx(buf)
  const all: unknown[][] = []
  ws.eachRow({ includeEmpty: false }, r => { all.push((r.values as unknown[]).slice(1)) })
  const flat = JSON.stringify(all)
  assert.ok(flat.includes('Doces da Ana'))
  assert.ok(flat.includes('Fevereiro de 2026'))
  assert.ok(flat.includes(DISCLAIMER))

  const venda = all.find(r => r[1] === 'Venda 1')!
  assert.equal(venda[6], 300) // número, não texto
  assert.equal(venda[8], 1450)
  const luz = all.find(r => r[1] === '=HYPERLINK("http://mal")')!
  assert.equal(typeof luz[1], 'string') // gravado como texto, nunca como fórmula
  assert.equal(luz[7], 120.5)
  const final = all.find(r => r[1] === 'Saldo final')!
  assert.equal(final[8], 1329.5)
})

test('XLSX: livro vazio gera arquivo válido com saldo anterior e final', async () => {
  const empty = buildLivroReport({ openingBalance: null, openingBalanceDate: null, from: d('2026-02-01'), to: d('2026-02-28'), entries: [] })
  const ws = await readXlsx(await livroToXlsx(empty, meta))
  let found = false
  ws.eachRow(r => { if ((r.values as unknown[])[2] === 'Saldo final') found = true })
  assert.ok(found)
})

// ───────────── PDF ─────────────

test('pdfSafeText troca o que a fonte padrão não desenha e mantém acentos do português', () => {
  assert.equal(pdfSafeText('Ação ção ãõ é ü ç — “ok” €'), 'Ação ção ãõ é ü ç — “ok” €')
  assert.equal(pdfSafeText('a → b 😀\tc\nd'), 'a ? b ? c d')
})

test('PDF: A4, abre sem erro e não quebra com caracteres fora da fonte', async () => {
  const weird = buildLivroReport({
    openingBalance: null, openingBalanceDate: null, from: d('2026-02-01'), to: d('2026-02-28'),
    entries: [e({ date: '2026-02-01', description: 'Café ☕ → loja 😀 中文' })],
  })
  const bytes = await livroToPdf(weird, meta)
  assert.equal(Buffer.from(bytes.subarray(0, 5)).toString(), '%PDF-')
  const doc = await PDFDocument.load(bytes)
  const { width, height } = doc.getPage(0).getSize()
  assert.equal(Math.round(width), 595)
  assert.equal(Math.round(height), 842)
  assert.equal(doc.getTitle(), 'Livro Caixa — Fevereiro de 2026')
})

test('PDF: muitos lançamentos quebram em várias páginas', async () => {
  const many = buildLivroReport({
    openingBalance: null, openingBalanceDate: null, from: d('2026-01-01'), to: d('2026-12-31'),
    entries: Array.from({ length: 200 }, (_, i) => e({ date: `2026-01-${String((i % 28) + 1).padStart(2, '0')}`, description: `Lançamento ${i}` })),
  })
  const doc = await PDFDocument.load(await livroToPdf(many, { ...meta, period: { kind: 'year', from: d('2026-01-01'), to: d('2026-12-31') } }))
  assert.ok(doc.getPageCount() >= 4, `páginas: ${doc.getPageCount()}`)
})

test('PDF: livro vazio gera uma página', async () => {
  const empty = buildLivroReport({ openingBalance: null, openingBalanceDate: null, from: d('2026-02-01'), to: d('2026-02-28'), entries: [] })
  const doc = await PDFDocument.load(await livroToPdf(empty, meta))
  assert.equal(doc.getPageCount(), 1)
})
