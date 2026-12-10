'use client'

import { authFetch } from '@/lib/session'

export type EntryType = 'revenue' | 'expense'
export type EntryStatus = 'completed' | 'pending' | 'cancelled'

export interface Entry {
  id: string
  type: EntryType
  description: string
  category: string
  value: string
  date: string
  status: EntryStatus
  paymentMethod: string | null
  counterparty: string | null
  documentNumber: string | null
  notes: string | null
  competence: string | null
  recurrenceId: string | null
  createdAt: string
  updatedAt: string | null
}

export interface Category {
  id: string
  name: string
  type: EntryType
  color: string
  archived: boolean
}

export interface FieldError { field: string; message: string }

export interface ApiError {
  status: number
  message: string
  details?: FieldError[]
  code?: string
  requiredPlan?: string
}

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiError }

const DEFAULT_MESSAGES: Record<number, string> = {
  401: 'Sua sessão expirou. Entre novamente.',
  403: 'Você não tem acesso a este recurso.',
  404: 'Não encontrado.',
  413: 'Arquivo grande demais.',
  429: 'Muitas requisições. Aguarde um instante e tente de novo.',
}

/** Chama a API do livro caixa e devolve dados ou um erro já com a mensagem do servidor. */
export async function lcRequest<T>(url: string, init: RequestInit & { json?: unknown } = {}): Promise<ApiResult<T>> {
  const { json, ...rest } = init
  const opts: RequestInit = { ...rest }
  if (json !== undefined) {
    opts.body = JSON.stringify(json)
    opts.headers = { ...(rest.headers ?? {}), 'Content-Type': 'application/json' }
  }
  let res: Response
  try {
    res = await authFetch(url, opts)
  } catch {
    return { ok: false, error: { status: 0, message: 'Sem conexão. Verifique a internet e tente de novo.' } }
  }
  let body: unknown = null
  try { body = await res.json() } catch { /* corpo vazio ou não-JSON */ }
  if (res.ok) return { ok: true, data: body as T }
  const b = (body ?? {}) as { error?: unknown; details?: unknown; code?: unknown; requiredPlan?: unknown }
  return {
    ok: false,
    error: {
      status: res.status,
      message: typeof b.error === 'string' ? b.error : DEFAULT_MESSAGES[res.status] ?? 'Erro inesperado. Tente novamente.',
      details: Array.isArray(b.details) ? (b.details as FieldError[]) : undefined,
      code: typeof b.code === 'string' ? b.code : undefined,
      requiredPlan: typeof b.requiredPlan === 'string' ? b.requiredPlan : undefined,
    },
  }
}

export const isPlanRequired = (e: ApiError | null | undefined) => e?.status === 403 && e.code === 'PLAN_REQUIRED'

/** Mapa campo → mensagem a partir de `details` (400). */
export function fieldErrors(e: ApiError | null | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  for (const d of e?.details ?? []) {
    const key = d.field.split('.')[0]
    if (!out[key]) out[key] = d.message
  }
  return out
}

function fileNameFrom(header: string | null, fallback: string): string {
  if (!header) return fallback
  const star = /filename\*=(?:UTF-8'')?([^;]+)/i.exec(header)
  const plain = /filename="?([^";]+)"?/i.exec(header)
  let name = star ? decodeURIComponent(star[1].replace(/"/g, '')) : plain?.[1] ?? ''
  name = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim()
  return name || fallback
}

/** Baixa um arquivo autenticado. Devolve a mensagem de erro (ou null se deu certo). */
export async function downloadFile(url: string, fallbackName: string): Promise<{ error: ApiError | null }> {
  let res: Response
  try {
    res = await authFetch(url)
  } catch {
    return { error: { status: 0, message: 'Sem conexão. Verifique a internet e tente de novo.' } }
  }
  if (!res.ok) {
    let message = 'Erro ao baixar arquivo'
    let code: string | undefined
    try {
      const j = await res.json()
      if (j?.error) message = j.error
      if (typeof j?.code === 'string') code = j.code
    } catch { /* mantém a mensagem genérica */ }
    return { error: { status: res.status, message, code } }
  }
  const blob = await res.blob()
  const objectUrl = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = objectUrl
  a.download = fileNameFrom(res.headers.get('Content-Disposition'), fallbackName)
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(objectUrl)
  return { error: null }
}

// ───────────── formatação (só exibição; contas ficam no servidor) ─────────────

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

/** "1234.50" → "R$ 1.234,50". O valor vem calculado pela API; aqui só se formata. */
export function fmtMoney(v: string | null | undefined): string {
  if (v === null || v === undefined || v === '') return '—'
  const n = Number(v)
  return Number.isFinite(n) ? BRL.format(n) : v
}

/** "2026-03-05" → "05/03/2026", sem passar por fuso horário. */
export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso
}

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
const MONTHS_LONG = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']

/** "2026-03" → "mar" */
export function monthShort(ym: string): string {
  const m = Number(ym.slice(5, 7))
  return MONTHS[m - 1] ?? ym
}

/** "2026-03" → "março de 2026" */
export function monthLong(ym: string): string {
  const m = Number(ym.slice(5, 7))
  return MONTHS_LONG[m - 1] ? `${MONTHS_LONG[m - 1]} de ${ym.slice(0, 4)}` : ym
}

/** "1234.50" → "1.234,50" para preencher o campo de valor. */
export function moneyToInput(v: string | null | undefined): string {
  if (!v) return ''
  const neg = v.startsWith('-')
  const [int, dec = '00'] = v.replace('-', '').split('.')
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${neg ? '-' : ''}${grouped},${dec.padEnd(2, '0').slice(0, 2)}`
}

// ───────────── rótulos ─────────────

export const TYPE_LABEL: Record<EntryType, string> = { revenue: 'Entrada', expense: 'Saída' }

export function statusLabel(status: EntryStatus, type: EntryType): string {
  if (status === 'cancelled') return 'Cancelado'
  if (status === 'pending') return type === 'revenue' ? 'A receber' : 'A pagar'
  return type === 'revenue' ? 'Recebido' : 'Pago'
}

export const PAYMENT_METHODS = ['Pix', 'Dinheiro', 'Cartão de crédito', 'Cartão de débito', 'Boleto', 'Transferência']

export const FREQUENCY_LABEL: Record<string, string> = { monthly: 'Mensal', weekly: 'Semanal', yearly: 'Anual' }
