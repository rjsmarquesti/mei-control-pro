'use client'

export const dynamic = 'force-dynamic'

import { useEffect, useState } from 'react'
import { LivroCaixaShell } from '@/components/livro-caixa/LivroCaixaShell'
import { EntryForm } from '@/components/livro-caixa/EntryForm'
import { Skeleton } from '@/components/ui/SkeletonCard'
import type { EntryType } from '@/components/livro-caixa/api'

export default function NovoLancamentoPage() {
  const [type, setType] = useState<EntryType | null>(null)

  useEffect(() => {
    const tipo = new URLSearchParams(window.location.search).get('tipo')
    setType(tipo === 'saida' ? 'expense' : 'revenue')
  }, [])

  return (
    <LivroCaixaShell title="Novo lançamento" description="Registre uma entrada ou saída de dinheiro do seu negócio.">
      <div className="glass-card p-5 sm:p-6 max-w-3xl">
        {type ? (
          <EntryForm defaultType={type} />
        ) : (
          <div className="space-y-4" aria-hidden="true">
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-11 w-2/3" />
          </div>
        )}
      </div>
    </LivroCaixaShell>
  )
}
