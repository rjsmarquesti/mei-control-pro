import { z } from 'zod'
import { Prisma } from '@prisma/client'
import { entryRowSchema } from './import-export'
import { parseDateOnly, toISODate } from './dates'
import { parseMoney, parseSignedMoney } from './money'

export const entryCreateSchema = entryRowSchema.omit({ seq: true })
// Sem `.default()`: no zod 4 o `.partial()` aplica o padrão a campo omitido e a edição parcial
// trocaria a categoria para "Outros" e o status para "completed".
export const entryUpdateSchema = entryCreateSchema.extend({
  category: z.string().trim().min(1).max(80),
  status: z.enum(['completed', 'pending', 'cancelled']),
}).partial()

export function serializeCategory(c: { id: string; name: string; type: string; color: string; archivedAt: Date | null }) {
  return { id: c.id, name: c.name, type: c.type, color: c.color, archived: c.archivedAt !== null }
}

const emptyToUndefined = (v: unknown) => (v === '' || v === undefined ? undefined : v)

const dateString = z.string().refine(v => { try { parseDateOnly(v); return true } catch { return false } }, 'Data inválida (use AAAA-MM-DD)')

export const listQuerySchema = z.object({
  from: z.preprocess(emptyToUndefined, dateString.optional()),
  to: z.preprocess(emptyToUndefined, dateString.optional()),
  type: z.preprocess(emptyToUndefined, z.enum(['revenue', 'expense']).optional()),
  status: z.preprocess(emptyToUndefined, z.enum(['completed', 'pending', 'cancelled']).optional()),
  category: z.preprocess(emptyToUndefined, z.string().max(80).optional()),
  paymentMethod: z.preprocess(emptyToUndefined, z.string().max(40).optional()),
  counterparty: z.preprocess(emptyToUndefined, z.string().max(120).optional()),
  q: z.preprocess(emptyToUndefined, z.string().max(100).optional()),
  page: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(100_000).default(1)),
  pageSize: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(100).default(20)),
  sort: z.preprocess(emptyToUndefined, z.enum(['date_desc', 'date_asc', 'value_desc', 'value_asc']).default('date_desc')),
})

export const categoryCreateSchema = z.object({
  name: z.string().trim().min(1).max(60),
  type: z.enum(['revenue', 'expense']),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
})

export const categoryUpdateSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  archived: z.boolean().optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
})

const nullableText = (max: number) =>
  z.preprocess(v => (v === '' ? null : v), z.string().trim().max(max).nullable().optional())

const signedMoney = z.union([z.string(), z.number()]).transform((v, ctx) => {
  try { return parseSignedMoney(v).toFixed(2) } catch (e) {
    ctx.addIssue({ code: 'custom', message: e instanceof Error ? e.message : 'Valor inválido' })
    return z.NEVER
  }
})

const positiveMoney = z.union([z.string(), z.number()]).transform((v, ctx) => {
  try { return parseMoney(v).toFixed(2) } catch (e) {
    ctx.addIssue({ code: 'custom', message: e instanceof Error ? e.message : 'Valor inválido' })
    return z.NEVER
  }
})

export const profileUpdateSchema = z.object({
  tradeName: nullableText(120),
  ownerName: nullableText(120),
  phone: nullableText(30),
  email: z.preprocess(v => (v === '' ? null : v), z.string().trim().email('E-mail inválido').max(160).nullable().optional()),
  mainActivity: nullableText(160),
  categoryLabel: nullableText(60),
  annualLimit: z.preprocess(v => (v === '' ? null : v), positiveMoney.nullable().optional()),
  limitSource: nullableText(200),
  limitSourceDate: z.preprocess(v => (v === '' ? null : v), dateString.nullable().optional()),
  openingBalance: z.preprocess(v => (v === '' ? undefined : v), signedMoney.optional()),
  openingBalanceDate: z.preprocess(v => (v === '' ? null : v), dateString.nullable().optional()),
})

type EntryRowDb = {
  id: bigint; type: string; description: string; category: string; value: Prisma.Decimal; date: Date; status: string
  paymentMethod: string | null; counterparty: string | null; documentNumber: string | null; notes: string | null
  competence: Date | null; recurrenceId: string | null; createdAt: Date; updatedAt: Date | null
}

export function serializeEntry(t: EntryRowDb) {
  return {
    id: String(t.id),
    type: t.type,
    description: t.description,
    category: t.category,
    value: t.value.toFixed(2),
    date: toISODate(t.date),
    status: t.status,
    paymentMethod: t.paymentMethod,
    counterparty: t.counterparty,
    documentNumber: t.documentNumber,
    notes: t.notes,
    competence: t.competence ? toISODate(t.competence) : null,
    recurrenceId: t.recurrenceId,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt ? t.updatedAt.toISOString() : null,
  }
}

type ProfileDb = {
  tradeName: string | null; ownerName: string | null; phone: string | null; email: string | null; mainActivity: string | null
  categoryLabel: string | null; annualLimit: Prisma.Decimal | null; limitSource: string | null; limitSourceDate: Date | null
  openingBalance: Prisma.Decimal; openingBalanceDate: Date | null
}

export function serializeProfile(p: ProfileDb) {
  return {
    tradeName: p.tradeName,
    ownerName: p.ownerName,
    phone: p.phone,
    email: p.email,
    mainActivity: p.mainActivity,
    categoryLabel: p.categoryLabel,
    annualLimit: p.annualLimit ? p.annualLimit.toFixed(2) : null,
    limitSource: p.limitSource,
    limitSourceDate: p.limitSourceDate ? toISODate(p.limitSourceDate) : null,
    openingBalance: p.openingBalance.toFixed(2),
    openingBalanceDate: p.openingBalanceDate ? toISODate(p.openingBalanceDate) : null,
  }
}
