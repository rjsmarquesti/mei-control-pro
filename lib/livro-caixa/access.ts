/**
 * Camada comum das rotas /api/livro-caixa/*.
 * O userId vem SEMPRE do token (nunca do corpo/URL); toda consulta filtra por ele.
 */
import { NextRequest, NextResponse } from 'next/server'
import type { ZodError } from 'zod'
import { getUserFromRequest } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { logSecurityEvent } from '@/lib/audit'
import { hasAccess, type Plan } from '@/lib/plans'
import { effectivePlan } from '@/lib/effective-plan'
import { todaySP } from './dates'

export interface AuthContext {
  userId: string
  plan: string
}

export function isResponse(x: unknown): x is NextResponse {
  return x instanceof NextResponse
}

export async function authenticate(req: NextRequest): Promise<AuthContext | NextResponse> {
  const userId = await getUserFromRequest(req)
  if (!userId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { subscriptionPlan: true, subscriptionExpiresAt: true, isTrial: true, status: true },
  })
  if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
  return { userId, plan: effectivePlan(user) }
}

export function requirePlan(plan: string, min: Plan): NextResponse | null {
  if (hasAccess(plan as Plan, min)) return null
  return NextResponse.json(
    { error: `Recurso disponível a partir do plano ${min === 'pro' ? 'Pro' : min}.`, code: 'PLAN_REQUIRED', requiredPlan: min },
    { status: 403 },
  )
}

export function badRequest(error: ZodError | string): NextResponse {
  if (typeof error === 'string') return NextResponse.json({ error }, { status: 400 })
  const details = error.issues.map(i => ({ field: i.path.join('.') || 'corpo', message: i.message }))
  return NextResponse.json({ error: 'Dados inválidos', details }, { status: 400 })
}

export const notFound = () => NextResponse.json({ error: 'Não encontrado' }, { status: 404 })

/** Nunca devolve a mensagem interna ao cliente nem registra dados do usuário. */
export function serverError(context: string, err: unknown): NextResponse {
  const name = err instanceof Error ? err.name : 'erro'
  const code = (err as { code?: string })?.code ?? ''
  console.error(`[livro-caixa] ${context}: ${name} ${code}`.trim())
  return NextResponse.json({ error: 'Erro interno. Tente novamente.' }, { status: 500 })
}

export async function readJson(req: NextRequest): Promise<{ ok: true; body: unknown } | { ok: false; res: NextResponse }> {
  try {
    return { ok: true, body: await req.json() }
  } catch {
    return { ok: false, res: badRequest('Corpo da requisição inválido (JSON esperado)') }
  }
}

export function parseBigIntId(raw: string): bigint | null {
  if (!/^\d{1,18}$/.test(raw)) return null
  return BigInt(raw)
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isUuid = (s: string) => UUID.test(s)

export function audit(
  req: NextRequest,
  userId: string,
  action: string,
  entityId: string | undefined,
  before?: Record<string, unknown>,
  after?: Record<string, unknown>,
) {
  return logSecurityEvent({
    userId,
    action,
    entity_type: action.split('.')[1],
    entity_id: entityId,
    before_data: before,
    after_data: after,
    ip: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
    user_agent: req.headers.get('user-agent'),
  })
}

/** Início do mês corrente em São Paulo (UTC-3 fixo desde 2019) como instante UTC. */
export function monthStartSP(now: Date = new Date()): Date {
  const [y, m] = todaySP(now).split('-')
  return new Date(`${y}-${m}-01T03:00:00.000Z`)
}

/** Limite de lançamentos/mês do plano free, igual ao das rotas antigas. */
export const FREE_MONTHLY_LIMIT = 100

/**
 * Lê o corpo JSON com teto de tamanho, sem carregar tudo na memória antes de checar
 * (o App Router não limita o corpo de route handlers). 413 se passar do teto.
 */
export async function readJsonLimited(
  req: NextRequest,
  maxBytes: number,
): Promise<{ ok: true; body: unknown } | { ok: false; res: NextResponse }> {
  const tooBig = () => ({ ok: false as const, res: NextResponse.json({ error: `Arquivo grande demais (máximo ${Math.floor(maxBytes / 1024 / 1024)} MB)` }, { status: 413 }) })
  const declared = Number(req.headers.get('content-length') ?? '0')
  if (declared > maxBytes) return tooBig()
  if (!req.body) return { ok: false, res: badRequest('Corpo da requisição vazio') }

  const reader = req.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > maxBytes) {
      await reader.cancel().catch(() => {})
      return tooBig()
    }
    chunks.push(value)
  }
  try {
    return { ok: true, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) }
  } catch {
    return { ok: false, res: badRequest('Corpo da requisição inválido (JSON esperado)') }
  }
}
