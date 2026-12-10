import { Prisma } from '@prisma/client'
import { formatDateBR } from './dates'

export interface CsvColumn {
  key: string
  header: string
  kind: 'text' | 'money' | 'date'
}

const FORMULA_START = /^[=+\-@\t\r]/

function formatCell(kind: CsvColumn['kind'], value: unknown): string {
  if (value === null || value === undefined || value === '') return ''
  if (kind === 'date') return formatDateBR(value as Date | string)
  if (kind === 'money') return new Prisma.Decimal(value as string).toFixed(2).replace('.', ',')
  const text = String(value)
  // Texto que o Excel/Calc interpretaria como fórmula ganha apóstrofo (CSV injection).
  return FORMULA_START.test(text) ? `'${text}` : text
}

function escapeCell(cell: string): string {
  return /[;"\r\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell
}

/** CSV para Excel pt-BR: BOM, separador `;`, CRLF. */
export function toCsv(columns: CsvColumn[], rows: Record<string, unknown>[]): string {
  const lines = [columns.map(c => escapeCell(c.header)).join(';')]
  for (const row of rows) {
    lines.push(columns.map(c => escapeCell(formatCell(c.kind, row[c.key]))).join(';'))
  }
  return `﻿${lines.join('\r\n')}\r\n`
}

export function parseCsv(input: string, opts: { unprotect?: boolean } = {}): string[][] {
  const text = input.replace(/^﻿/, '')
  const firstLine = text.split(/\r?\n/, 1)[0] ?? ''
  const delimiter = firstLine.includes(';') ? ';' : ','
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false

  const endCell = () => { row.push(cell); cell = '' }
  const endRow = () => { endCell(); rows.push(row); row = [] }

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++ } else quoted = false
      } else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === delimiter) endCell()
    else if (ch === '\r') { if (text[i + 1] === '\n') i++; endRow() }
    else if (ch === '\n') endRow()
    else cell += ch
  }
  if (cell !== '' || row.length > 0) endRow()

  const clean = rows.filter(r => !(r.length === 1 && r[0] === ''))
  return opts.unprotect
    ? clean.map(r => r.map(c => (/^'[=+\-@\t\r]/.test(c) ? c.slice(1) : c)))
    : clean
}
