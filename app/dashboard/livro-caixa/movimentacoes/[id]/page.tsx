'use client'

export const dynamic = 'force-dynamic'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { ArrowLeft, FileQuestion, Repeat, Trash2 } from 'lucide-react'
import { LivroCaixaShell } from '@/components/livro-caixa/LivroCaixaShell'
import { EntryForm } from '@/components/livro-caixa/EntryForm'
import { ConfirmDialog } from '@/components/livro-caixa/ConfirmDialog'
import { EmptyState, focusRing, Notice, SignedValue, StatusPill } from '@/components/livro-caixa/ui'
import { fmtDate, lcRequest, type ApiError, type Entry } from '@/components/livro-caixa/api'
import { Skeleton } from '@/components/ui/SkeletonCard'
import { cn } from '@/lib/utils'

export default function LancamentoPage() {
  const params = useParams<{ id: string }>()
  const id = params?.id ?? ''
  const router = useRouter()
  const [entry, setEntry] = useState<Entry | null>(null)
  const [loadError, setLoadError] = useState<ApiError | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')

  useEffect(() => {
    let alive = true
    lcRequest<Entry>(`/api/livro-caixa/entries/${encodeURIComponent(id)}`).then(r => {
      if (!alive) return
      if (r.ok) setEntry(r.data)
      else setLoadError(r.error)
    })
    return () => { alive = false }
  }, [id])

  async function handleDelete() {
    if (!entry || deleting) return
    setDeleting(true)
    setDeleteError('')
    const r = await lcRequest<{ ok: true }>(`/api/livro-caixa/entries/${encodeURIComponent(entry.id)}?confirm=true`, { method: 'DELETE' })
    if (r.ok) {
      router.push('/dashboard/livro-caixa/movimentacoes?excluido=1')
      return
    }
    setDeleting(false)
    setConfirmOpen(false)
    setDeleteError(r.error.message)
  }

  const back = (
    <Link href="/dashboard/livro-caixa/movimentacoes" className={cn('btn-outline min-h-11', focusRing)}>
      <ArrowLeft size={16} aria-hidden="true" /> Voltar à lista
    </Link>
  )

  return (
    <LivroCaixaShell title="Lançamento" description="Confira, corrija ou exclua este lançamento." actions={back}>
      {loadError ? (
        <div className="glass-card">
          <EmptyState
            icon={FileQuestion}
            title={loadError.status === 404 ? 'Lançamento não encontrado' : 'Não foi possível abrir o lançamento'}
            text={loadError.status === 404 ? 'Ele pode ter sido excluído.' : loadError.message}
            action={back}
          />
        </div>
      ) : !entry ? (
        <div className="glass-card p-6 space-y-4 max-w-3xl" aria-busy="true" aria-label="Carregando lançamento">
          <Skeleton className="h-6 w-56" />
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-2/3" />
        </div>
      ) : (
        <div className="space-y-4 max-w-3xl">
          <div className="glass-card p-5 flex flex-wrap items-center gap-x-6 gap-y-2">
            <SignedValue type={entry.type} value={entry.value} status={entry.status} className="text-2xl" />
            <StatusPill status={entry.status} type={entry.type} />
            <span className="text-sm text-muted-foreground">{fmtDate(entry.date)}</span>
            {entry.recurrenceId && (
              <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">
                <Repeat size={14} aria-hidden="true" /> Gerado por uma recorrência
              </span>
            )}
          </div>

          {deleteError && <Notice kind="error">{deleteError}</Notice>}

          <div className="glass-card p-5 sm:p-6">
            <EntryForm
              key={entry.id}
              initial={entry}
              onSaved={setEntry}
              extraActions={
                <button
                  type="button"
                  onClick={() => setConfirmOpen(true)}
                  className={cn('btn-ghost min-h-11 text-red-700 dark:text-red-400', focusRing)}
                >
                  <Trash2 size={16} aria-hidden="true" /> Excluir
                </button>
              }
            />
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title="Excluir este lançamento?"
        confirmLabel="Excluir lançamento"
        busyLabel="Excluindo…"
        danger
        busy={deleting}
        onConfirm={handleDelete}
        onClose={() => setConfirmOpen(false)}
      >
        {entry && (
          <p>
            &ldquo;{entry.description}&rdquo; de {fmtDate(entry.date)} será apagado e o saldo será recalculado.
            Essa ação não pode ser desfeita. Se o lançamento só não aconteceu, você pode marcá-lo como cancelado em vez de excluir.
          </p>
        )}
      </ConfirmDialog>
    </LivroCaixaShell>
  )
}
