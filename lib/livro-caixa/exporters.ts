/**
 * Exportação do livro caixa em CSV, XLSX (só escrita, AP-035) e PDF A4.
 * Todos partem do mesmo `LivroReport`, então os números batem com a tela.
 */
import ExcelJS from 'exceljs'
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import { toCsv, type CsvColumn } from './csv'
import { formatDateBR, toISODate } from './dates'
import { formatBRL } from './money'
import type { LivroReport, Period } from './reports'

export const DISCLAIMER =
  'Esta ferramenta auxilia na organização financeira e não substitui orientação contábil ou fiscal profissional.'

export interface ExportMeta {
  businessName: string | null
  period: Period
  generatedAt: string // DD/MM/AAAA HH:mm, horário de São Paulo
  truncated: boolean
}

const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']

export function periodLabel(p: Period): string {
  if (p.kind === 'month') return `${MONTHS[p.from.getUTCMonth()]} de ${p.from.getUTCFullYear()}`
  if (p.kind === 'year') return `Ano de ${p.from.getUTCFullYear()}`
  return `${formatDateBR(p.from)} a ${formatDateBR(p.to)}`
}

export function exportFileName(p: Period, ext: 'csv' | 'xlsx' | 'pdf'): string {
  const from = toISODate(p.from)
  const suffix = p.kind === 'month' ? from.slice(0, 7) : p.kind === 'year' ? from.slice(0, 4) : `${from}_${toISODate(p.to)}`
  return `livro-caixa-${suffix}.${ext}`
}

const HEADERS = ['Data', 'Descrição', 'Categoria', 'Forma de pagamento', 'Cliente/Fornecedor', 'Nº documento', 'Entrada', 'Saída', 'Saldo']

interface FlatRow {
  date: string; description: string; category: string; paymentMethod: string; counterparty: string; documentNumber: string
  revenue: string | null; expense: string | null; balance: string
}

/** Linhas na ordem do livro: saldo anterior, lançamentos e saldo final. */
function flatten(r: LivroReport, p: Period): FlatRow[] {
  const blank = { category: '', paymentMethod: '', counterparty: '', documentNumber: '' }
  return [
    { ...blank, date: toISODate(p.from), description: 'Saldo anterior', revenue: null, expense: null, balance: r.summary.previousBalance },
    ...r.rows.map(x => ({
      date: x.date,
      description: x.description,
      category: x.category,
      paymentMethod: x.paymentMethod ?? '',
      counterparty: x.counterparty ?? '',
      documentNumber: x.documentNumber ?? '',
      revenue: x.type === 'expense' ? null : x.value,
      expense: x.type === 'expense' ? x.value : null,
      balance: x.balanceAfter,
    })),
    { ...blank, date: toISODate(p.to), description: 'Saldo final', revenue: r.summary.revenues, expense: r.summary.expenses, balance: r.summary.finalBalance },
  ]
}

// ───────────── CSV ─────────────

const CSV_COLUMNS: CsvColumn[] = [
  { key: 'date', header: HEADERS[0], kind: 'date' },
  { key: 'description', header: HEADERS[1], kind: 'text' },
  { key: 'category', header: HEADERS[2], kind: 'text' },
  { key: 'paymentMethod', header: HEADERS[3], kind: 'text' },
  { key: 'counterparty', header: HEADERS[4], kind: 'text' },
  { key: 'documentNumber', header: HEADERS[5], kind: 'text' },
  { key: 'revenue', header: HEADERS[6], kind: 'money' },
  { key: 'expense', header: HEADERS[7], kind: 'money' },
  { key: 'balance', header: HEADERS[8], kind: 'money' },
]

export function livroToCsv(r: LivroReport, meta: ExportMeta): string {
  return toCsv(CSV_COLUMNS, flatten(r, meta.period) as unknown as Record<string, unknown>[])
}

// ───────────── XLSX ─────────────

const num = (v: string | null) => (v === null ? null : Number(v))

export async function livroToXlsx(r: LivroReport, meta: ExportMeta): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Livro Caixa MEI'
  wb.created = new Date()
  const ws = wb.addWorksheet('Livro Caixa', { pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } })

  ws.addRow(['Livro Caixa']).font = { bold: true, size: 14 }
  ws.addRow([meta.businessName || '—'])
  ws.addRow([`Período: ${periodLabel(meta.period)}`])
  ws.addRow([`Gerado em: ${meta.generatedAt}`])
  if (meta.truncated) ws.addRow(['Atenção: volume acima do limite do relatório; confira os totais.'])
  ws.addRow([])

  const header = ws.addRow(HEADERS)
  header.font = { bold: true }
  header.eachCell(c => { c.border = { bottom: { style: 'thin' } } })

  for (const row of flatten(r, meta.period)) {
    const added = ws.addRow([
      new Date(`${row.date}T00:00:00.000Z`),
      row.description,
      row.category || null,
      row.paymentMethod || null,
      row.counterparty || null,
      row.documentNumber || null,
      num(row.revenue),
      num(row.expense),
      num(row.balance),
    ])
    if (row.description === 'Saldo anterior' || row.description === 'Saldo final') {
      if (!row.category) added.font = { bold: true }
    }
  }

  ws.addRow([])
  ws.addRow([DISCLAIMER]).font = { italic: true, size: 9 }

  const widths = [12, 40, 22, 18, 26, 16, 14, 14, 16]
  widths.forEach((w, i) => { ws.getColumn(i + 1).width = w })
  ws.getColumn(1).numFmt = 'dd/mm/yyyy'
  for (const c of [7, 8, 9]) ws.getColumn(c).numFmt = '#,##0.00;[Red]-#,##0.00'

  return Buffer.from(await wb.xlsx.writeBuffer())
}

// ───────────── PDF ─────────────

const WIN_ANSI_EXTRA = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ')

/** A fonte padrão do PDF (WinAnsi) só desenha Latin-1 e poucos extras; o resto vira "?". */
export function pdfSafeText(text: string): string {
  let out = ''
  for (const ch of text) {
    const c = ch.codePointAt(0)!
    if (ch === '\t' || ch === '\n' || ch === '\r') out += ' '
    else if ((c >= 32 && c <= 126) || (c >= 160 && c <= 255) || WIN_ANSI_EXTRA.has(ch)) out += ch
    else out += '?'
  }
  return out
}

const A4: [number, number] = [595.28, 841.89]
const MARGIN = 40
const ROW_H = 14
const FOOTER_H = 36
const COLS = [
  { title: 'Data', width: 52, align: 'left' as const },
  { title: 'Descrição', width: 175, align: 'left' as const },
  { title: 'Categoria', width: 80, align: 'left' as const },
  { title: 'Entrada', width: 68, align: 'right' as const },
  { title: 'Saída', width: 68, align: 'right' as const },
  { title: 'Saldo', width: 72, align: 'right' as const },
]

function fit(text: string, font: PDFFont, size: number, max: number): string {
  let t = pdfSafeText(text)
  if (font.widthOfTextAtSize(t, size) <= max) return t
  while (t.length > 1 && font.widthOfTextAtSize(`${t}…`, size) > max) t = t.slice(0, -1)
  return `${t}…`
}

export async function livroToPdf(r: LivroReport, meta: ExportMeta): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const label = periodLabel(meta.period)
  doc.setTitle(`Livro Caixa — ${label}`)
  doc.setCreator('Livro Caixa MEI')
  doc.setProducer('Livro Caixa MEI')
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const dark = rgb(0.1, 0.1, 0.12)
  const muted = rgb(0.38, 0.38, 0.42)
  const line = rgb(0.8, 0.8, 0.84)

  const text = (page: PDFPage, s: string, x: number, y: number, size: number, f: PDFFont = font, color = dark) =>
    page.drawText(pdfSafeText(s), { x, y, size, font: f, color })

  let page = doc.addPage(A4)
  let y = A4[1] - MARGIN

  text(page, 'Livro Caixa', MARGIN, y - 16, 16, bold)
  y -= 34
  text(page, meta.businessName || '—', MARGIN, y, 10)
  y -= 14
  text(page, `Período: ${label}    Gerado em: ${meta.generatedAt}`, MARGIN, y, 9, font, muted)
  y -= 22

  const boxes: [string, string][] = [
    ['Saldo anterior', r.summary.previousBalance],
    ['Entradas', r.summary.revenues],
    ['Saídas', r.summary.expenses],
    ['Saldo final', r.summary.finalBalance],
  ]
  const boxW = (A4[0] - 2 * MARGIN - 3 * 8) / 4
  boxes.forEach(([k, v], i) => {
    const x = MARGIN + i * (boxW + 8)
    page.drawRectangle({ x, y: y - 34, width: boxW, height: 38, borderColor: line, borderWidth: 0.8 })
    text(page, k, x + 6, y - 10, 8, font, muted)
    text(page, formatBRL(v), x + 6, y - 26, 11, bold)
  })
  y -= 54
  if (meta.truncated) {
    text(page, 'Atenção: volume acima do limite do relatório; confira os totais.', MARGIN, y, 8, bold)
    y -= 14
  }

  const drawHeader = () => {
    page.drawRectangle({ x: MARGIN, y: y - 4, width: A4[0] - 2 * MARGIN, height: ROW_H, color: rgb(0.93, 0.93, 0.95) })
    let x = MARGIN
    for (const c of COLS) {
      const w = bold.widthOfTextAtSize(c.title, 8)
      text(page, c.title, c.align === 'right' ? x + c.width - 4 - w : x + 3, y, 8, bold)
      x += c.width
    }
    y -= ROW_H + 2
  }
  drawHeader()

  const money = (v: string | null) => (v === null ? '' : formatBRL(v))
  for (const row of flatten(r, meta.period)) {
    if (y < MARGIN + FOOTER_H) {
      page = doc.addPage(A4)
      y = A4[1] - MARGIN - 10
      drawHeader()
    }
    const summaryRow = !row.category && (row.description === 'Saldo anterior' || row.description === 'Saldo final')
    const f = summaryRow ? bold : font
    const desc = row.counterparty ? `${row.description} — ${row.counterparty}` : row.description
    const cells = [formatDateBR(row.date), desc, row.category, money(row.revenue), money(row.expense), money(row.balance)]
    let x = MARGIN
    cells.forEach((cell, i) => {
      const c = COLS[i]
      const t = fit(cell, f, 8, c.width - 7)
      const w = f.widthOfTextAtSize(t, 8)
      page.drawText(t, { x: c.align === 'right' ? x + c.width - 4 - w : x + 3, y, size: 8, font: f, color: dark })
      x += c.width
    })
    page.drawLine({ start: { x: MARGIN, y: y - 4 }, end: { x: A4[0] - MARGIN, y: y - 4 }, thickness: 0.4, color: line })
    y -= ROW_H
  }

  const pages = doc.getPages()
  pages.forEach((p, i) => {
    text(p, DISCLAIMER, MARGIN, MARGIN - 14, 7, font, muted)
    const pg = `Página ${i + 1} de ${pages.length}`
    text(p, pg, A4[0] - MARGIN - font.widthOfTextAtSize(pg, 7), MARGIN - 26, 7, font, muted)
  })

  return doc.save()
}
