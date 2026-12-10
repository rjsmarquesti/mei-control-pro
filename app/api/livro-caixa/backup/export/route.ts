export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import { audit, authenticate, badRequest, isResponse, requirePlan, serverError } from '@/lib/livro-caixa/access'
import { BackupTooLargeError, exportUserBackup } from '@/lib/livro-caixa/backup'
import { todaySP } from '@/lib/livro-caixa/dates'

/** Backup completo do usuário em JSON (Pro+). Sem ids internos nem dados de outros usuários. */
export async function GET(req: NextRequest) {
  const auth = await authenticate(req)
  if (isResponse(auth)) return auth
  const denied = requirePlan(auth.plan, 'pro')
  if (denied) return denied
  try {
    const backup = await exportUserBackup(auth.userId)
    await audit(req, auth.userId, 'livro_caixa.backup.export', undefined, undefined, {
      entries: backup.entries.length, categories: backup.categories.length,
    })
    return new NextResponse(JSON.stringify(backup, null, 2), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="livro-caixa-backup-${todaySP()}.json"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (err) {
    if (err instanceof BackupTooLargeError) return badRequest(err.message)
    return serverError('backup.export', err)
  }
}
