'use client'

export const dynamic = 'force-dynamic'

import { useState } from 'react'
import { Archive, ArchiveRestore, Check, Pencil, Plus, Tag, X } from 'lucide-react'
import { otherFieldErrors, useFocusFirstInvalid } from '@/components/livro-caixa/useFocusFirstInvalid'
import { LivroCaixaShell } from '@/components/livro-caixa/LivroCaixaShell'
import { describedBy, EmptyState, Field, focusRing, inputCls, Notice, Spinner, tone } from '@/components/livro-caixa/ui'
import { fieldErrors, lcRequest, type ApiError, type Category, type EntryType } from '@/components/livro-caixa/api'
import { useCategories } from '@/components/livro-caixa/useCategories'
import { Skeleton } from '@/components/ui/SkeletonCard'
import { cn } from '@/lib/utils'

const GROUPS: { type: EntryType; title: string }[] = [
  { type: 'revenue', title: 'Categorias de entrada' },
  { type: 'expense', title: 'Categorias de saída' },
]

export default function CategoriasLivroPage() {
  const { items, setItems, loading, error: loadError, reload } = useCategories(true)
  const [showArchived, setShowArchived] = useState(false)
  const [name, setName] = useState('')
  const [type, setType] = useState<EntryType>('expense')
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState<ApiError | null>(null)
  const [msg, setMsg] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [rowError, setRowError] = useState<{ id: string; message: string } | null>(null)

  async function create(e: React.FormEvent) {
    e.preventDefault()
    if (creating) return
    setCreating(true)
    setCreateError(null)
    setMsg('')
    const r = await lcRequest<Category>('/api/livro-caixa/categories', { method: 'POST', json: { name, type } })
    setCreating(false)
    if (!r.ok) {
      // nome duplicado (409) vem sem details: o erro é do campo Nome
      setCreateError(r.error.status === 409 && !r.error.details?.length ? { ...r.error, details: [{ field: 'name', message: r.error.message }] } : r.error)
      return
    }
    setItems(list => [...list, r.data])
    setName('')
    setMsg(`Categoria "${r.data.name}" criada.`)
  }

  async function patch(cat: Category, body: { name?: string; archived?: boolean }, done: string) {
    setBusyId(cat.id)
    setRowError(null)
    setCreateError(null)
    setMsg('')
    const r = await lcRequest<Category>(`/api/livro-caixa/categories/${cat.id}`, { method: 'PATCH', json: body })
    setBusyId(null)
    if (!r.ok) { setRowError({ id: cat.id, message: r.error.message }); return false }
    setItems(list => list.map(c => (c.id === cat.id ? r.data : c)))
    setMsg(done)
    return true
  }

  async function saveRename(cat: Category) {
    if (editName.trim() === cat.name) { setEditingId(null); return }
    const ok = await patch(cat, { name: editName }, `Categoria renomeada para "${editName.trim()}".`)
    if (ok) setEditingId(null)
  }

  const cErrs = fieldErrors(createError)
  const formRef = useFocusFirstInvalid(createError)
  const extraErrors = otherFieldErrors(createError, ['name', 'type'])
  const archivedCount = items.filter(c => c.archived).length

  return (
    <LivroCaixaShell
      title="Categorias"
      description="Organize entradas e saídas. Renomear ou arquivar não altera lançamentos antigos: eles guardam o nome usado na época."
    >
      <form ref={formRef} onSubmit={create} className="glass-card p-5 space-y-4" aria-labelledby="cat-new-title">
        <h2 id="cat-new-title" className="text-base font-bold text-foreground">Nova categoria</h2>
        <div className="grid gap-3 sm:grid-cols-[1fr_12rem_auto] sm:items-end">
          <Field id="cat-name" label="Nome" required error={cErrs.name}>
            <input {...describedBy('cat-name', cErrs.name)} type="text" maxLength={60} value={name} onChange={e => { setName(e.target.value); setCreateError(null) }} placeholder="Ex.: Embalagens" className={inputCls} required />
          </Field>
          <Field id="cat-type" label="Usada em" error={cErrs.type}>
            <select {...describedBy('cat-type', cErrs.type)} value={type} onChange={e => setType(e.target.value as EntryType)} className={inputCls}>
              <option value="expense">Saídas</option>
              <option value="revenue">Entradas</option>
            </select>
          </Field>
          <button type="submit" disabled={creating || !name.trim()} className={cn('btn-primary min-h-11 disabled:opacity-60 disabled:cursor-not-allowed', focusRing)}>
            {creating ? <Spinner /> : <Plus size={16} aria-hidden="true" />}
            {creating ? 'Criando…' : 'Criar categoria'}
          </button>
        </div>
        {createError && !createError.details?.length && <Notice kind="error">{createError.message}</Notice>}
        {extraErrors.length > 0 && <Notice kind="error">{extraErrors.join(' ')}</Notice>}
      </form>

      {msg && <Notice kind="success">{msg}</Notice>}

      {loadError ? (
        <Notice kind="error">
          {loadError.message}{' '}
          <button type="button" onClick={reload} className={cn('underline font-semibold rounded', focusRing)}>Tentar de novo</button>
        </Notice>
      ) : (
        <>
          <div className="flex items-center justify-end">
            <label className="inline-flex items-center gap-2 min-h-11 text-sm text-foreground cursor-pointer">
              <input type="checkbox" checked={showArchived} onChange={e => setShowArchived(e.target.checked)} className="h-4 w-4 accent-[color:var(--primary)]" />
              Mostrar arquivadas{archivedCount > 0 && <span className="text-muted-foreground tabular-nums">({archivedCount})</span>}
            </label>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {GROUPS.map(g => {
              const list = items
                .filter(c => c.type === g.type && (showArchived || !c.archived))
                .sort((a, b) => Number(a.archived) - Number(b.archived) || a.name.localeCompare(b.name, 'pt-BR'))
              return (
                <section key={g.type} aria-labelledby={`cat-${g.type}`} className="glass-card">
                  <h2 id={`cat-${g.type}`} className={cn('px-5 pt-5 pb-3 text-base font-bold', tone[g.type])}>{g.title}</h2>
                  {loading ? (
                    <div className="px-5 pb-5 space-y-2" aria-hidden="true">
                      {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-11 w-full" />)}
                    </div>
                  ) : list.length === 0 ? (
                    <EmptyState icon={Tag} title="Nenhuma categoria aqui" text="Crie uma categoria no formulário acima." />
                  ) : (
                    <ul className="divide-y divide-border/70 border-t border-border">
                      {list.map(c => {
                        const busy = busyId === c.id
                        const editing = editingId === c.id
                        return (
                          <li key={c.id} className="px-5 py-2.5">
                            <div className="flex items-center gap-2 min-h-11">
                              {editing ? (
                                <form
                                  className="flex flex-1 items-center gap-2 min-w-0"
                                  onSubmit={e => { e.preventDefault(); void saveRename(c) }}
                                >
                                  <label htmlFor={`cat-edit-${c.id}`} className="sr-only">Novo nome para {c.name}</label>
                                  <input
                                    id={`cat-edit-${c.id}`}
                                    autoFocus
                                    type="text"
                                    maxLength={60}
                                    value={editName}
                                    onChange={e => setEditName(e.target.value)}
                                    onKeyDown={e => { if (e.key === 'Escape') setEditingId(null) }}
                                    className={cn(inputCls, 'flex-1 min-w-0')}
                                  />
                                  <button type="submit" disabled={busy || !editName.trim()} aria-label="Salvar nome" className={cn('btn-ghost min-h-11 min-w-11 !px-0', tone.revenue, focusRing)}>
                                    {busy ? <Spinner /> : <Check size={16} aria-hidden="true" />}
                                  </button>
                                  <button type="button" onClick={() => setEditingId(null)} aria-label="Cancelar" className={cn('btn-ghost min-h-11 min-w-11 !px-0', focusRing)}>
                                    <X size={16} aria-hidden="true" />
                                  </button>
                                </form>
                              ) : (
                                <>
                                  <span className={cn('flex-1 min-w-0 truncate text-sm', c.archived ? 'text-muted-foreground' : 'text-foreground font-medium')}>
                                    {c.name}
                                    {c.archived && <span className="ml-2 text-xs">(arquivada)</span>}
                                  </span>
                                  {!c.archived && (
                                    <button
                                      type="button"
                                      onClick={() => { setEditingId(c.id); setEditName(c.name); setRowError(null) }}
                                      aria-label={`Renomear ${c.name}`}
                                      className={cn('btn-ghost min-h-11 min-w-11 !px-2', focusRing)}
                                    >
                                      <Pencil size={15} aria-hidden="true" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => patch(c, { archived: !c.archived }, c.archived ? `"${c.name}" voltou para a lista.` : `"${c.name}" foi arquivada.`)}
                                    aria-label={c.archived ? `Desarquivar ${c.name}` : `Arquivar ${c.name}`}
                                    className={cn('btn-ghost min-h-11 !px-2 sm:!px-3 disabled:opacity-60', focusRing)}
                                  >
                                    {busy ? <Spinner /> : c.archived ? <ArchiveRestore size={15} aria-hidden="true" /> : <Archive size={15} aria-hidden="true" />}
                                    <span className="hidden sm:inline">{c.archived ? 'Desarquivar' : 'Arquivar'}</span>
                                  </button>
                                </>
                              )}
                            </div>
                            {rowError?.id === c.id && <p role="alert" className={cn('text-xs font-medium pb-1', tone.expense)}>{rowError.message}</p>}
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </section>
              )
            })}
          </div>
          <p className="text-xs text-muted-foreground">Categorias arquivadas somem do formulário de lançamento, mas continuam nos relatórios dos lançamentos antigos.</p>
        </>
      )}
    </LivroCaixaShell>
  )
}
