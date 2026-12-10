import { NextRequest, NextResponse } from 'next/server'
import { audit, authenticate, badRequest, isResponse, readJsonLimited, requirePlan, serverError } from './access'
import { analyzeImport, commitImport, ImportValidationError, MAX_BACKUP_BYTES, previewOf } from './backup'

/** Pré-visualização (nada é gravado) e confirmação (exige `confirm: true`). Pro+. */
export async function handleImport(req: NextRequest, mode: 'preview' | 'commit') {
  const auth = await authenticate(req)
  if (isResponse(auth)) return auth
  const denied = requirePlan(auth.plan, 'pro')
  if (denied) return denied

  const json = await readJsonLimited(req, MAX_BACKUP_BYTES)
  if (!json.ok) return json.res
  const body = json.body as { backup?: unknown; confirm?: unknown } | null
  if (!body || typeof body !== 'object' || Array.isArray(body)) return badRequest('Envie { backup: ... }')
  if (mode === 'commit' && body.confirm !== true) {
    return badRequest('Confirmação obrigatória para importar (confirm: true)')
  }

  try {
    const analysis = await analyzeImport(auth.userId, body.backup)
    if (mode === 'preview') return NextResponse.json(previewOf(analysis))

    const result = await commitImport(auth.userId, analysis)
    await audit(req, auth.userId, 'livro_caixa.backup.import', undefined, undefined, {
      created: result.created,
      duplicates: analysis.duplicates,
      invalid: analysis.invalid.length,
      categoriesCreated: result.categoriesCreated,
      profileApplied: result.profileApplied,
    })
    return NextResponse.json({ ...result, duplicates: analysis.duplicates, invalidCount: analysis.invalid.length })
  } catch (err) {
    if (err instanceof ImportValidationError) return badRequest(err.message)
    return serverError(`backup.import.${mode}`, err)
  }
}
