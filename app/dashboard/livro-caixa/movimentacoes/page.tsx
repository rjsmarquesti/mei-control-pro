'use client'

export const dynamic = 'force-dynamic'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ChevronLeft, ChevronRight, ListFilter, Plus, Search, SearchX, BookOpen } from 'lucide-react'
import { LivroCaixaShell } from '@/components/livro-caixa/LivroCaixaShell'
import { EntryList } from '@/components/livro-caixa/EntryList'
import { EmptyState, Field, focusRing, inputCls, Notice, Spinner } from '@/components/livro-caixa/ui'
import { fieldErrors, lcRequest, PAYMENT_METHODS, type ApiError, type Entry } from '@/components/livro-caixa/api'
import { useCategories } from '@/components/livro-caixa/useCategories'
import { Skeleton } from '@/components/ui/SkeletonCard'
import { cn } from '@/lib/utils'

const PAGE_SIZE = 20

interface Filters {
  from: string
  to: string
  type: string
  status: string
  category: string
  paymentMethod: string
  counterparty: string
  q: string
  sort: string
}

const EMPTY: Filters = { from: '', to: '', type: '', status: '', category: '', paymentMethod: '', counterparty: '', q: '', sort: 'date_desc' }
const KEYS = Object.keys(EMPTY) as (keyof Filters)[]

interface ListResponse { items: Entry[]; total: number; page: number; pageSize: number }

function toQuery(f: Filters, page: number): string {
  const sp = new URLSearchParams()
  for (const k of KEYS) if (f[k] && !(k === 'sort' && f[k] === 'date_desc')) sp.set(k, f[k])
  if (page > 1) sp.set('page', String(page))
  return sp.toString()
}

const activeCount = (f: Filters) => KEYS.filter(k => k !== 'sort' && f[k]).length

export default function MovimentacoesPage() {
  const [ready, setReady] = useState(false)
  const [draft, setDraft] = useState<Filters>(EMPTY)
  const [applied, setApplied] = useState<Filters>(EMPTY)
  const [page, setPage] = useState(1)
  const [data, setData] = useState<ListResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<ApiError | null>(null)
  const [showFilters, setShowFilters] = useState(false)
  const [flash, setFlash] = useState('')
  const listTop = useRef<HTMLDivElement>(null)
  const { items: categories } = useCategories(true)

  // filtros iniciais vindos da URL (ex.: links do painel)
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search)
    const f = { ...EMPTY }
    for (const k of KEYS) { const v = sp.get(k); if (v) f[k] = v }
    const p = Number(sp.get('page'))
    setDraft(f)
    setApplied(f)
    setPage(Number.isInteger(p) && p > 0 ? p : 1)
    if (sp.get('excluido') === '1') setFlash('Lançamento excluído.')
    setReady(true)
  }, [])

  const load = useCallback(async (f: Filters, p: number) => {
    setLoading(true)
    const qs = toQuery(f, p)
    const r = await lcRequest<ListResponse>(`/api/livro-caixa/entries?pageSize=${PAGE_SIZE}${qs ? `&${qs}` : ''}`)
    if (r.ok) { setData(r.data); setError(null) } else setError(r.error)
    setLoading(false)
    window.history.replaceState(null, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`)
  }, [])

  useEffect(() => { if (ready) void load(applied, page) }, [ready, applied, page, load])

  function apply(e?: React.FormEvent) {
    e?.preventDefault()
    setFlash('')
    setPage(1)
    setApplied({ ...draft })
  }

  function clear() {
    setDraft(EMPTY)
    setPage(1)
    setApplied(EMPTY)
  }

  function goPage(p: number) {
    setPage(p)
    listTop.current?.scrollIntoView({ block: 'start' })
  }

  const errs = fieldErrors(error)
  const totalPages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1
  const nActive = activeCount(applied)
  const setD = (k: keyof Filters, v: string) => setDraft(d => ({ ...d, [k]: v }))
  const catNames = Array.from(new Set(categories.filter(c => !draft.type || c.type === draft.type).map(c => c.name))).sort((a, b) => a.localeCompare(b, 'pt-BR'))

  return (
    <LivroCaixaShell
      title="Movimentações"
      description="Todas as entradas e saídas registradas. Toque em um lançamento para ver ou corrigir."
      actions={
        <Link href="/dashboard/livro-caixa/movimentacoes/nova" className={cn('btn-primary min-h-11', focusRing)}>
          <Plus size={16} aria-hidden="true" /> Novo lançamento
        </Link>
      }
    >
      {flash && <Notice kind="success">{flash}</Notice>}

      <form onSubmit={apply} className="glass-card p-4 space-y-4" role="search" aria-label="Filtrar movimentações">
        <div className="flex gap-2">
          <div className="relative flex-1 min-w-0">
            <label htmlFor="mv-q" className="sr-only">Buscar pela descrição</label>
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" aria-hidden="true" />
            <input
              id="mv-q"
              type="search"
              maxLength={100}
              value={draft.q}
              onChange={e => setD('q', e.target.value)}
              placeholder="Buscar pela descrição"
              className={cn(inputCls, 'pl-9')}
            />
          </div>
          <button type="submit" className={cn('btn-primary min-h-11 shrink-0', focusRing)}>Buscar</button>
          <button
            type="button"
            onClick={() => setShowFilters(s => !s)}
            aria-expanded={showFilters}
            aria-controls="mv-filters"
            className={cn('btn-outline min-h-11 shrink-0 lg:hidden', focusRing)}
          >
            <ListFilter size={16} aria-hidden="true" />
            <span className="sr-only sm:not-sr-only">Filtros</span>
            {nActive > 0 && <span className="text-xs font-semibold tabular-nums">({nActive})</span>}
          </button>
        </div>

        <div id="mv-filters" className={cn('grid gap-3 sm:grid-cols-2 lg:grid-cols-4', showFilters ? 'grid' : 'hidden lg:grid')}>
          <Field id="mv-from" label="De" error={errs.from}>
            <input id="mv-from" type="date" value={draft.from} onChange={e => setD('from', e.target.value)} className={inputCls} />
          </Field>
          <Field id="mv-to" label="Até" error={errs.to}>
            <input id="mv-to" type="date" value={draft.to} onChange={e => setD('to', e.target.value)} className={inputCls} />
          </Field>
          <Field id="mv-type" label="Tipo">
            <select id="mv-type" value={draft.type} onChange={e => setDraft(d => ({ ...d, type: e.target.value, category: '' }))} className={inputCls}>
              <option value="">Entradas e saídas</option>
              <option value="revenue">Só entradas</option>
              <option value="expense">Só saídas</option>
            </select>
          </Field>
          <Field id="mv-status" label="Situação">
            <select id="mv-status" value={draft.status} onChange={e => setD('status', e.target.value)} className={inputCls}>
              <option value="">Todas</option>
              <option value="completed">Pago / recebido</option>
              <option value="pending">Pendente</option>
              <option value="cancelled">Cancelado</option>
            </select>
          </Field>
          <Field id="mv-category" label="Categoria">
            <select id="mv-category" value={draft.category} onChange={e => setD('category', e.target.value)} className={inputCls}>
              <option value="">Todas</option>
              {draft.category && !catNames.includes(draft.category) && <option value={draft.category}>{draft.category}</option>}
              {catNames.map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          </Field>
          <Field id="mv-payment" label="Forma de pagamento">
            <input id="mv-payment" type="text" list="mv-payment-list" maxLength={40} value={draft.paymentMethod} onChange={e => setD('paymentMethod', e.target.value)} className={inputCls} />
            <datalist id="mv-payment-list">{PAYMENT_METHODS.map(p => <option key={p} value={p} />)}</datalist>
          </Field>
          <Field id="mv-counterparty" label="Cliente ou fornecedor">
            <input id="mv-counterparty" type="text" maxLength={120} value={draft.counterparty} onChange={e => setD('counterparty', e.target.value)} className={inputCls} />
          </Field>
          <Field id="mv-sort" label="Ordenar por">
            <select id="mv-sort" value={draft.sort} onChange={e => setD('sort', e.target.value)} className={inputCls}>
              <option value="date_desc">Mais recentes primeiro</option>
              <option value="date_asc">Mais antigos primeiro</option>
              <option value="value_desc">Maior valor</option>
              <option value="value_asc">Menor valor</option>
            </select>
          </Field>
          <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap gap-2 justify-end">
            {(nActive > 0 || activeCount(draft) > 0) && (
              <button type="button" onClick={clear} className={cn('btn-ghost min-h-11', focusRing)}>Limpar filtros</button>
            )}
            <button type="submit" className={cn('btn-outline min-h-11', focusRing)}>Aplicar filtros</button>
          </div>
        </div>
      </form>

      <div ref={listTop} className="scroll-mt-4">
        {error && !errs.from && !errs.to && <Notice kind="error" className="mb-3">{error.message}</Notice>}

        <div className="glass-card">
          <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-border">
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {loading && !data ? 'Carregando…' : data ? `${data.total} ${data.total === 1 ? 'lançamento' : 'lançamentos'}` : ''}
            </p>
            {loading && data && <Spinner className="text-muted-foreground" />}
          </div>

          {!data && loading ? (
            <div className="p-4 space-y-3" aria-hidden="true">
              {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
            </div>
          ) : data && data.items.length === 0 ? (
            nActive > 0 ? (
              <EmptyState
                icon={SearchX}
                title="Nada encontrado com esses filtros"
                text="Tente outro período ou limpe os filtros."
                action={<button type="button" onClick={clear} className={cn('btn-outline min-h-11', focusRing)}>Limpar filtros</button>}
              />
            ) : (
              <EmptyState
                icon={BookOpen}
                title="Seu livro caixa está vazio"
                text="Registre a primeira entrada ou saída para começar a acompanhar o caixa."
                action={<Link href="/dashboard/livro-caixa/movimentacoes/nova" className={cn('btn-primary min-h-11', focusRing)}><Plus size={16} aria-hidden="true" /> Novo lançamento</Link>}
              />
            )
          ) : data ? (
            <div className={cn('transition-opacity duration-150', loading && 'opacity-60')}>
              <EntryList items={data.items} />
            </div>
          ) : null}

          {data && data.total > PAGE_SIZE && (
            <nav aria-label="Paginação" className="flex items-center justify-between gap-2 px-4 py-3 border-t border-border">
              <button
                type="button"
                onClick={() => goPage(page - 1)}
                disabled={page <= 1 || loading}
                className={cn('btn-outline min-h-11 disabled:opacity-50 disabled:cursor-not-allowed', focusRing)}
              >
                <ChevronLeft size={16} aria-hidden="true" /> Anterior
              </button>
              <span className="text-sm text-muted-foreground tabular-nums">Página {page} de {totalPages}</span>
              <button
                type="button"
                onClick={() => goPage(page + 1)}
                disabled={page >= totalPages || loading}
                className={cn('btn-outline min-h-11 disabled:opacity-50 disabled:cursor-not-allowed', focusRing)}
              >
                Próxima <ChevronRight size={16} aria-hidden="true" />
              </button>
            </nav>
          )}
        </div>

        <p className="mt-3 text-xs text-muted-foreground">
          O saldo de caixa conta só o que já foi pago ou recebido. Lançamentos pendentes aparecem como contas a pagar ou a receber; cancelados não entram nas contas.
          Para ver o saldo linha a linha de um período, abra o <Link href="/dashboard/livro-caixa/relatorios" className="underline">relatório do livro caixa</Link>.
        </p>
      </div>
    </LivroCaixaShell>
  )
}
