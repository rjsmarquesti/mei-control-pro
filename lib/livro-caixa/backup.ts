/**
 * Backup completo do Livro Caixa e restauração sem duplicar.
 *
 * Deduplicação: a chave de cada lançamento vem do conteúdo (data, tipo, descrição, valor,
 * nº documento) + `seq` para repetidos idênticos, na ordem (data, id). Lançamentos criados
 * pela tela não têm `importKey` gravada, então a chave deles é recalculada com a mesma
 * regra e a mesma ordem do backup — importar o próprio backup não cria nada.
 */
import { prisma } from '@/lib/prisma'
import { buildBackup, computeKeys, parseBackup, planImport, type ImportRow, type ParsedBackup } from './import-export'
import { profileUpdateSchema, serializeProfile } from './schemas'
import { competenceOf, parseDateOnly } from './dates'
import { MAX_REPORT_ROWS } from './report-data'

export const MAX_BACKUP_BYTES = 5 * 1024 * 1024
export const PREVIEW_SAMPLE = 10

/** Erro causado pelo arquivo/volume do usuário (vira 400), nunca por falha interna. */
export class ImportValidationError extends Error {}
export class BackupTooLargeError extends ImportValidationError {}

const ORDER = [{ date: 'asc' as const }, { id: 'asc' as const }]

export async function exportUserBackup(userId: string) {
  const [entries, categories, profile] = await Promise.all([
    prisma.transaction.findMany({
      where: { userId },
      orderBy: ORDER,
      take: MAX_REPORT_ROWS + 1,
      select: {
        date: true, type: true, description: true, value: true, category: true, status: true, competence: true,
        paymentMethod: true, counterparty: true, documentNumber: true, notes: true,
      },
    }),
    prisma.category.findMany({ where: { userId }, orderBy: { createdAt: 'asc' }, select: { name: true, type: true, archivedAt: true } }),
    prisma.businessProfile.findUnique({ where: { userId } }),
  ])
  if (entries.length > MAX_REPORT_ROWS) throw new BackupTooLargeError('Volume acima do limite do backup')
  return buildBackup({
    exportedAt: new Date(),
    entries,
    categories: categories.map(c => ({ name: c.name, type: c.type, archived: c.archivedAt !== null })),
    profile: profile ? serializeProfile(profile) : null,
  })
}

async function existingKeys(userId: string): Promise<Set<string>> {
  const rows = await prisma.transaction.findMany({
    where: { userId },
    orderBy: ORDER,
    take: MAX_REPORT_ROWS + 1,
    select: { date: true, type: true, description: true, value: true, documentNumber: true, importKey: true },
  })
  if (rows.length > MAX_REPORT_ROWS) throw new BackupTooLargeError('Volume acima do limite para importar')
  const computed = computeKeys(userId, rows.map(r => ({ ...r, value: r.value.toFixed(2) })))
  const keys = new Set(computed)
  for (const r of rows) if (r.importKey) keys.add(r.importKey)
  return keys
}

type ProfileAction = 'will_apply' | 'kept_current' | 'absent' | 'invalid'

function isPristine(p: { tradeName: string | null; ownerName: string | null; phone: string | null; email: string | null; mainActivity: string | null; categoryLabel: string | null; annualLimit: unknown; openingBalance: { isZero(): boolean }; openingBalanceDate: Date | null }) {
  return !p.tradeName && !p.ownerName && !p.phone && !p.email && !p.mainActivity && !p.categoryLabel
    && p.annualLimit === null && p.openingBalance.isZero() && p.openingBalanceDate === null
}

export interface ImportAnalysis {
  toCreate: ImportRow[]
  duplicates: number
  invalid: { index: number; errors: string[] }[]
  categories: { name: string; type: string; archived: boolean }[]
  profileAction: ProfileAction
  profileData: Record<string, unknown> | null
}

/** Lança `Error` com mensagem para o usuário quando o arquivo é inválido. */
export async function analyzeImport(userId: string, json: unknown): Promise<ImportAnalysis> {
  let parsed: ParsedBackup
  try {
    parsed = parseBackup(json)
  } catch (e) {
    throw new ImportValidationError(e instanceof Error ? e.message : 'Arquivo de backup inválido')
  }
  const keys = await existingKeys(userId)
  let plan: ReturnType<typeof planImport>
  try {
    plan = planImport({ userId, existingKeys: keys, rows: parsed.entries })
  } catch (e) {
    throw new ImportValidationError(e instanceof Error ? e.message : 'Arquivo de backup inválido')
  }

  const current = await prisma.category.findMany({ where: { userId }, select: { name: true, type: true } })
  const have = new Set(current.map(c => `${c.type}|${c.name.trim().toLowerCase()}`))
  const categories: ImportAnalysis['categories'] = []
  for (const c of parsed.categories) {
    const k = `${c.type}|${c.name.trim().toLowerCase()}`
    if (have.has(k)) continue
    have.add(k)
    categories.push({ name: c.name.trim(), type: c.type, archived: c.archived })
  }

  let profileAction: ProfileAction = 'absent'
  let profileData: Record<string, unknown> | null = null
  if (parsed.profile) {
    const p = profileUpdateSchema.safeParse(parsed.profile)
    const existing = await prisma.businessProfile.findUnique({ where: { userId } })
    if (!p.success) profileAction = 'invalid'
    else if (existing && !isPristine(existing)) profileAction = 'kept_current'
    else { profileAction = 'will_apply'; profileData = p.data }
  }

  return {
    toCreate: plan.toCreate,
    duplicates: plan.duplicates.length,
    invalid: [...parsed.invalid, ...plan.invalid].sort((a, b) => a.index - b.index),
    categories,
    profileAction,
    profileData,
  }
}

export function previewOf(a: ImportAnalysis) {
  return {
    toCreate: a.toCreate.length,
    duplicates: a.duplicates,
    invalid: a.invalid.slice(0, 100),
    invalidCount: a.invalid.length,
    categoriesToCreate: a.categories.length,
    profile: a.profileAction,
    sample: a.toCreate.slice(0, PREVIEW_SAMPLE).map(r => ({
      date: r.date, type: r.type, description: r.description, value: r.value, category: r.category, status: r.status,
    })),
  }
}

/** Grava o que a análise aprovou, numa transação. Unique (userId, importKey) segura duplo envio. */
export async function commitImport(userId: string, a: ImportAnalysis): Promise<{ created: number; categoriesCreated: number; profileApplied: boolean }> {
  return prisma.$transaction(async tx => {
    const { count } = a.toCreate.length === 0 ? { count: 0 } : await tx.transaction.createMany({
      data: a.toCreate.map(r => ({
        userId,
        type: r.type,
        description: r.description,
        category: r.category,
        value: r.value,
        date: parseDateOnly(r.date),
        status: r.status,
        paymentMethod: r.paymentMethod ?? null,
        counterparty: r.counterparty ?? null,
        documentNumber: r.documentNumber ?? null,
        notes: r.notes ?? null,
        competence: r.competence ? competenceOf(parseDateOnly(r.competence)) : null,
        importKey: r.importKey,
      })),
      skipDuplicates: true,
    })

    if (a.categories.length > 0) {
      await tx.category.createMany({
        data: a.categories.map(c => ({ userId, name: c.name, type: c.type, archivedAt: c.archived ? new Date() : null })),
      })
    }

    let profileApplied = false
    if (a.profileAction === 'will_apply' && a.profileData) {
      const d = a.profileData as Record<string, string | null | undefined>
      const data = {
        tradeName: d.tradeName ?? null,
        ownerName: d.ownerName ?? null,
        phone: d.phone ?? null,
        email: d.email ?? null,
        mainActivity: d.mainActivity ?? null,
        categoryLabel: d.categoryLabel ?? null,
        annualLimit: d.annualLimit ?? null,
        limitSource: d.limitSource ?? null,
        limitSourceDate: d.limitSourceDate ? parseDateOnly(d.limitSourceDate) : null,
        openingBalance: d.openingBalance ?? '0',
        openingBalanceDate: d.openingBalanceDate ? parseDateOnly(d.openingBalanceDate) : null,
      }
      await tx.businessProfile.upsert({ where: { userId }, create: { userId, ...data }, update: data })
      profileApplied = true
    }
    return { created: count, categoriesCreated: a.categories.length, profileApplied }
  })
}
