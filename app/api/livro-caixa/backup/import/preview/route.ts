export const dynamic = 'force-dynamic'

import { NextRequest } from 'next/server'
import { handleImport } from '@/lib/livro-caixa/import-handler'

export async function POST(req: NextRequest) {
  return handleImport(req, 'preview')
}
