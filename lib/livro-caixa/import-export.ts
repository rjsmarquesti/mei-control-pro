/**
 * Backup (JSON) e importação do livro caixa.
 * Regras: nunca confia em userId/id do arquivo; valida linha a linha; não duplica
 * (chave determinística) e não perde lançamentos legítimos idênticos (seq).
 */
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { parseMoney } from './money'
import { parseDateOnly, toISODate } from './dates'

export const MAX_IMPORT_ROWS = 5000
export const BACKUP_FORMAT_VERSION = 1

const dateString = z.string().refine(v => {
  try { parseDateOnly(v); return true } catch { return false }
}, 'Data inválida (use AAAA-MM-DD)')

const moneyField = z.union([z.string(), z.number()]).transform((v, ctx) => {
  try { return parseMoney(v).toFixed(2) } catch (e) {
    ctx.addIssue({ code: 'custom', message: e instanceof Error ? e.message : 'Valor inválido' })
    return z.NEVER
  }
})

const optText = (max: number) =>
  z.preprocess(v => (v === '' || v === null ? undefined : v), z.string().trim().max(max).optional())

export const entryRowSchema = z.object({
  date: dateString,
  type: z.enum(['revenue', 'expense']),
  description: z.string().trim().min(1, 'Descrição obrigatória').max(200),
  value: moneyField,
  category: z.string().trim().min(1).max(80).default('Outros'),
  status: z.enum(['completed', 'pending', 'cancelled']).default('completed'),
  paymentMethod: optText(40),
  counterparty: optText(120),
  documentNumber: optText(60),
  notes: optText(1000),
  competence: z.preprocess(v => (v === '' ? null : v), dateString.nullable().optional()),
  seq: z.number().int().min(0).max(100_000).optional(),
}) // chaves desconhecidas (userId, id, ...) são descartadas

export type EntryRow = z.infer<typeof entryRowSchema>
export type ImportRow = EntryRow & { importKey: string }

interface KeyInput {
  date: string | Date
  type: string
  description: string
  value: string | number
  documentNumber?: string | null
  seq?: number
}

export function importKey(userId: string, row: KeyInput): string {
  const date = row.date instanceof Date ? toISODate(row.date) : String(row.date).slice(0, 10)
  const description = row.description.trim().replace(/\s+/g, ' ').toLowerCase()
  const value = parseMoney(row.value).toFixed(2)
  const doc = (row.documentNumber ?? '').trim().toLowerCase()
  return createHash('sha256').update(JSON.stringify([userId, date, row.type, description, value, doc, row.seq ?? 0])).digest('hex')
}

/** Chaves de uma lista na ordem dada; repetidos idênticos recebem seq 0,1,2... */
export function computeKeys(userId: string, rows: KeyInput[]): string[] {
  const seen = new Map<string, number>()
  return rows.map(r => {
    const base = importKey(userId, { ...r, seq: 0 })
    const n = seen.get(base) ?? 0
    seen.set(base, n + 1)
    return n === 0 ? base : importKey(userId, { ...r, seq: n })
  })
}

export interface ImportPlan {
  toCreate: ImportRow[]
  duplicates: { index: number; key: string }[]
  invalid: { index: number; errors: string[] }[]
}

export function planImport(p: { userId: string; existingKeys: Set<string>; rows: unknown[] }): ImportPlan {
  if (p.rows.length > MAX_IMPORT_ROWS) throw new Error(`O arquivo tem linhas demais (máximo ${MAX_IMPORT_ROWS})`)
  const seen = new Set<string>()
  const plan: ImportPlan = { toCreate: [], duplicates: [], invalid: [] }

  p.rows.forEach((raw, i) => {
    const index = typeof (raw as { sourceIndex?: unknown })?.sourceIndex === 'number' ? (raw as { sourceIndex: number }).sourceIndex : i
    const parsed = entryRowSchema.safeParse(raw)
    if (!parsed.success) {
      plan.invalid.push({ index, errors: parsed.error.issues.map(is => `${is.path.join('.') || 'linha'}: ${is.message}`) })
      return
    }
    const key = importKey(p.userId, parsed.data)
    if (p.existingKeys.has(key) || seen.has(key)) {
      plan.duplicates.push({ index, key })
      return
    }
    seen.add(key)
    plan.toCreate.push({ ...parsed.data, importKey: key })
  })
  return plan
}

// ───────────────────────── Backup ─────────────────────────

interface BackupEntryInput {
  date: Date
  type: string
  description: string
  value: string | number | { toFixed(n: number): string }
  category: string
  status: string
  competence: Date | null
  paymentMethod?: string | null
  counterparty?: string | null
  documentNumber?: string | null
  notes?: string | null
}

export function buildBackup(p: {
  exportedAt: Date
  entries: BackupEntryInput[]
  categories: { name: string; type: string; archived: boolean }[]
  profile: Record<string, unknown> | null
}) {
  const counts = new Map<string, number>()
  const entries = p.entries.map(e => {
    const value = typeof e.value === 'object' ? e.value.toFixed(2) : parseMoney(e.value).toFixed(2)
    const group = importKey('_', { date: e.date, type: e.type, description: e.description, value, documentNumber: e.documentNumber })
    const seq = counts.get(group) ?? 0
    counts.set(group, seq + 1)
    return {
      date: toISODate(e.date),
      type: e.type,
      description: e.description,
      value,
      category: e.category,
      status: e.status,
      competence: e.competence ? toISODate(e.competence) : null,
      paymentMethod: e.paymentMethod ?? null,
      counterparty: e.counterparty ?? null,
      documentNumber: e.documentNumber ?? null,
      notes: e.notes ?? null,
      seq,
    }
  })
  return {
    formatVersion: BACKUP_FORMAT_VERSION,
    exportedAt: p.exportedAt.toISOString(),
    entries,
    categories: p.categories,
    profile: p.profile,
  }
}

const categorySchema = z.object({
  name: z.string().trim().min(1).max(80),
  type: z.enum(['revenue', 'expense']),
  archived: z.boolean().default(false),
})

const envelopeSchema = z.object({
  formatVersion: z.literal(BACKUP_FORMAT_VERSION),
  exportedAt: z.string().optional(),
  entries: z.array(z.unknown()).max(MAX_IMPORT_ROWS),
  categories: z.array(categorySchema).max(500).default([]),
  profile: z.record(z.string(), z.unknown()).nullable().optional(),
})

export interface ParsedBackup {
  entries: (EntryRow & { sourceIndex: number })[]
  invalid: { index: number; errors: string[] }[]
  categories: z.infer<typeof categorySchema>[]
  profile: Record<string, unknown> | null
}

/** Valida o envelope do backup e cada lançamento; linhas ruins vão para `invalid` (não derrubam o resto). */
export function parseBackup(json: unknown): ParsedBackup {
  const env = envelopeSchema.safeParse(json)
  if (!env.success) throw new Error('Arquivo de backup inválido ou de versão não suportada')
  const entries: ParsedBackup['entries'] = []
  const invalid: ParsedBackup['invalid'] = []
  env.data.entries.forEach((raw, index) => {
    const r = entryRowSchema.safeParse(raw)
    if (r.success) entries.push({ ...r.data, sourceIndex: index })
    else invalid.push({ index, errors: r.error.issues.map(is => `${is.path.join('.') || 'linha'}: ${is.message}`) })
  })
  return { entries, invalid, categories: env.data.categories, profile: env.data.profile ?? null }
}
