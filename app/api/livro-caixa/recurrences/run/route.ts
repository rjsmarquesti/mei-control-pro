export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import { createHash, timingSafeEqual } from 'node:crypto'
import { serverError } from '@/lib/livro-caixa/access'
import { materializeRecurrences } from '@/lib/livro-caixa/recurrences'

const MIN_SECRET_LENGTH = 32

function sameSecret(given: string, expected: string): boolean {
  const a = createHash('sha256').update(given).digest()
  const b = createHash('sha256').update(expected).digest()
  return timingSafeEqual(a, b)
}

/**
 * Chamado por um agendador (ex.: n8n) uma vez ao dia. Autenticado só por segredo no
 * cabeçalho — token de usuário não vale aqui. A env é lida na hora (nunca no módulo),
 * para não quebrar o build (AP-008). Resposta traz só a contagem, sem dados de ninguém.
 */
export async function POST(req: NextRequest) {
  const expected = process.env.RECURRENCE_CRON_SECRET
  if (!expected || expected.length < MIN_SECRET_LENGTH) {
    return NextResponse.json({ error: 'Servidor não configurado.' }, { status: 503 })
  }
  const given = req.headers.get('x-cron-secret') ?? ''
  if (!given || !sameSecret(given, expected)) {
    return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
  }
  try {
    const created = await materializeRecurrences()
    return NextResponse.json({ ok: true, created })
  } catch (err) {
    return serverError('recurrence.run', err)
  }
}
