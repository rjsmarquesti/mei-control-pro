'use client'

export const dynamic = 'force-dynamic'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Pause, Play, Plus, Repeat, XCircle } from 'lucide-react'
import { otherFieldErrors, useFocusFirstInvalid } from '@/components/livro-caixa/useFocusFirstInvalid'
import { LivroCaixaShell } from '@/components/livro-caixa/LivroCaixaShell'
import { ConfirmDialog } from '@/components/livro-caixa/ConfirmDialog'
import { describedBy, EmptyState, Field, focusRing, inputCls, Notice, PlanUpsell, SignedValue, Spinner, tone, toneBg } from '@/components/livro-caixa/ui'
import {
  fieldErrors, fmtDate, FREQUENCY_LABEL, isPlanRequired, lcRequest, PAYMENT_METHODS, TYPE_LABEL,
  type ApiError, type EntryType,
} from '@/components/livro-caixa/api'
import { useCategories } from '@/components/livro-caixa/useCategories'
import { Skeleton } from '@/components/ui/SkeletonCard'
import { usePlan } from '@/hooks/usePlan'
import { todaySP } from '@/lib/livro-caixa/dates'
import { cn } from '@/lib/utils'

interface Recurrence {
  id: string
  type: EntryType
  description: string
  category: string
  value: string
  paymentMethod: string | null
  counterparty: string | null
  notes: string | null
  frequency: 'monthly' | 'weekly' | 'yearly'
  startDate: string
  endDate: string | null
  status: 'active' | 'paused' | 'cancelled'
  createdAt: string
  generatedCount?: number
}

const STATUS = {
  active: { label: 'Ativa', key: 'revenue' as const },
  paused: { label: 'Pausada', key: 'pending' as const },
  cancelled: { label: 'Cancelada', key: 'muted' as const },
}

const blank = () => ({
  type: 'expense' as EntryType, description: '', value: '', category: '', frequency: 'monthly',
  startDate: todaySP(), endDate: '', paymentMethod: '', counterparty: '', notes: '',
})

export default function RecorrenciasPage() {
  const { hasAccess, loading: planLoading } = usePlan()
  const allowed = hasAccess('pro')
  const [items, setItems] = useState<Recurrence[] | null>(null)
  const [loadError, setLoadError] = useState<ApiError | null>(null)
  const [form, setForm] = useState(blank)
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState<ApiError | null>(null)
  const [msg, setMsg] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [actionError, setActionError] = useState('')
  const [toCancel, setToCancel] = useState<Recurrence | null>(null)
  const { items: categories } = useCategories(false)

  const load = useCallback(async () => {
    const r = await lcRequest<{ items: Recurrence[] }>('/api/livro-caixa/recurrences')
    if (r.ok) { setItems(r.data.items); setLoadError(null) } else setLoadError(r.error)
  }, [])

  useEffect(() => { if (!planLoading && allowed) void load() }, [planLoading, allowed, load])

  const catOptions = useMemo(() => categories.filter(c => c.type === form.type).map(c => c.name), [categories, form.type])
  useEffect(() => {
    if (!form.category && catOptions.length) setForm(f => (f.category ? f : { ...f, category: catOptions[0] }))
  }, [catOptions, form.category])

  const set = (k: keyof ReturnType<typeof blank>, v: string) => setForm(f => ({ ...f, [k]: v }))

  async function create(e: React.FormEvent) {
    e.preventDefault()
    if (creating) return
    setCreating(true)
    setCreateError(null)
    setMsg('')
    const r = await lcRequest<Recurrence>('/api/livro-caixa/recurrences', {
      method: 'POST',
      json: { ...form, category: form.category || undefined, endDate: form.endDate || null },
    })
    setCreating(false)
    if (!r.ok) { setCreateError(r.error); return }
    setItems(list => [r.data, ...(list ?? [])])
    setForm(f => ({ ...blank(), type: f.type, category: f.category }))
    const n = r.data.generatedCount ?? 0
    setMsg(`Recorrência criada.${n > 0 ? ` ${n} ${n === 1 ? 'lançamento pendente foi gerado' : 'lançamentos pendentes foram gerados'} até hoje.` : ''}`)
  }

  async function changeStatus(rec: Recurrence, status: Recurrence['status']) {
    setBusyId(rec.id)
    setActionError('')
    setMsg('')
    const r = await lcRequest<Recurrence>(`/api/livro-caixa/recurrences/${rec.id}`, { method: 'PATCH', json: { status } })
    setBusyId(null)
    setToCancel(null)
    if (!r.ok) { setActionError(r.error.message); return }
    setItems(list => (list ?? []).map(x => (x.id === rec.id ? r.data : x)))
    setMsg(status === 'paused' ? 'Recorrência pausada.' : status === 'active' ? 'Recorrência retomada.' : 'Recorrência cancelada.')
  }

  const errs = fieldErrors(createError)
  const formRef = useFocusFirstInvalid(createError)
  const extraErrors = otherFieldErrors(createError, ['type', 'description', 'value', 'category', 'frequency', 'startDate', 'endDate', 'paymentMethod', 'counterparty', 'notes'])
  const planDenied = !planLoading && (!allowed || isPlanRequired(loadError))

  return (
    <LivroCaixaShell
      title="Recorrências"
      description="Contas que se repetem, como aluguel ou mensalidade. Na data de cada repetição o app cria um lançamento pendente; quando pagar ou receber, abra o lançamento e marque como pago."
    >
      {planLoading ? (
        <Skeleton className="h-40 w-full rounded-2xl" />
      ) : planDenied ? (
        <PlanUpsell feature="Recorrências" message="Com o plano Pro, contas que se repetem entram sozinhas como pendentes no livro caixa." />
      ) : (
        <>
          <form ref={formRef} onSubmit={create} noValidate className="glass-card p-5 sm:p-6 space-y-4" aria-labelledby="rec-new-title">
            <h2 id="rec-new-title" className="text-base font-bold text-foreground">Nova recorrência</h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field id="rec-type" label="Tipo" error={errs.type}>
                <select {...describedBy('rec-type', errs.type)} value={form.type} onChange={e => setForm(f => ({ ...f, type: e.target.value as EntryType, category: '' }))} className={inputCls}>
                  <option value="expense">Saída (conta a pagar)</option>
                  <option value="revenue">Entrada (valor a receber)</option>
                </select>
              </Field>
              <Field id="rec-description" label="Descrição" required error={errs.description} className="lg:col-span-2">
                <input {...describedBy('rec-description', errs.description)} type="text" maxLength={200} value={form.description} onChange={e => set('description', e.target.value)} placeholder="Ex.: Aluguel da loja" className={inputCls} />
              </Field>
              <Field id="rec-value" label="Valor (R$)" required error={errs.value}>
                <input {...describedBy('rec-value', errs.value)} type="text" inputMode="decimal" value={form.value} onChange={e => set('value', e.target.value)} placeholder="0,00" className={cn(inputCls, 'tabular-nums')} />
              </Field>
              <Field id="rec-category" label="Categoria" error={errs.category}>
                <select {...describedBy('rec-category', errs.category)} value={form.category} onChange={e => set('category', e.target.value)} className={inputCls}>
                  {catOptions.length === 0 && <option value="">Outros</option>}
                  {catOptions.map(n => <option key={n} value={n}>{n}</option>)}
                </select>
              </Field>
              <Field id="rec-frequency" label="Repete" error={errs.frequency}>
                <select {...describedBy('rec-frequency', errs.frequency)} value={form.frequency} onChange={e => set('frequency', e.target.value)} className={inputCls}>
                  <option value="monthly">Todo mês</option>
                  <option value="weekly">Toda semana</option>
                  <option value="yearly">Todo ano</option>
                </select>
              </Field>
              <Field id="rec-start" label="Primeira data" required error={errs.startDate}>
                <input {...describedBy('rec-start', errs.startDate)} type="date" value={form.startDate} onChange={e => set('startDate', e.target.value)} className={inputCls} />
              </Field>
              <Field id="rec-end" label="Última data (opcional)" error={errs.endDate}>
                <input {...describedBy('rec-end', errs.endDate)} type="date" value={form.endDate} onChange={e => set('endDate', e.target.value)} className={inputCls} />
              </Field>
              <Field id="rec-payment" label="Forma de pagamento" error={errs.paymentMethod}>
                <input {...describedBy('rec-payment', errs.paymentMethod)} type="text" list="rec-payment-list" maxLength={40} value={form.paymentMethod} onChange={e => set('paymentMethod', e.target.value)} className={inputCls} />
                <datalist id="rec-payment-list">{PAYMENT_METHODS.map(p => <option key={p} value={p} />)}</datalist>
              </Field>
              <Field id="rec-counterparty" label={form.type === 'revenue' ? 'Cliente' : 'Fornecedor'} error={errs.counterparty}>
                <input {...describedBy('rec-counterparty', errs.counterparty)} type="text" maxLength={120} value={form.counterparty} onChange={e => set('counterparty', e.target.value)} className={inputCls} />
              </Field>
              <Field id="rec-notes" label="Observações" error={errs.notes} className="sm:col-span-2 lg:col-span-3">
                <input {...describedBy('rec-notes', errs.notes)} type="text" maxLength={1000} value={form.notes} onChange={e => set('notes', e.target.value)} className={inputCls} />
              </Field>
            </div>
            {createError && !createError.details?.length && <Notice kind="error">{createError.message}</Notice>}
            {extraErrors.length > 0 && <Notice kind="error">{extraErrors.join(' ')}</Notice>}
            <div className="flex justify-end">
              <button type="submit" disabled={creating} aria-busy={creating || undefined} className={cn('btn-primary min-h-11 disabled:opacity-60 disabled:cursor-not-allowed', focusRing)}>
                {creating ? <Spinner /> : <Plus size={16} aria-hidden="true" />}
                {creating ? 'Criando…' : 'Criar recorrência'}
              </button>
            </div>
          </form>

          {msg && <Notice kind="success">{msg}</Notice>}
          {actionError && <Notice kind="error">{actionError}</Notice>}

          <section aria-labelledby="rec-list-title" className="glass-card">
            <h2 id="rec-list-title" className="px-5 pt-5 pb-3 text-base font-bold text-foreground">Suas recorrências</h2>
            {loadError && !isPlanRequired(loadError) ? (
              <div className="px-5 pb-5">
                <Notice kind="error">
                  {loadError.message}{' '}
                  <button type="button" onClick={load} className={cn('underline font-semibold rounded', focusRing)}>Tentar de novo</button>
                </Notice>
              </div>
            ) : items === null ? (
              <div className="px-5 pb-5 space-y-2" aria-hidden="true">
                {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}
              </div>
            ) : items.length === 0 ? (
              <EmptyState icon={Repeat} title="Nenhuma recorrência" text="Crie uma acima para não esquecer contas fixas como aluguel, internet ou mensalidades." />
            ) : (
              <ul className="divide-y divide-border/70 border-t border-border">
                {items.map(rec => {
                  const st = STATUS[rec.status]
                  const busy = busyId === rec.id
                  return (
                    <li key={rec.id} className="px-5 py-4 flex flex-col sm:flex-row sm:items-center gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-sm font-semibold text-foreground">{rec.description}</p>
                          <span className={cn('px-2 py-0.5 rounded-full text-xs font-semibold', tone[st.key], toneBg[st.key])}>{st.label}</span>
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {TYPE_LABEL[rec.type]}, {FREQUENCY_LABEL[rec.frequency]?.toLowerCase()}, desde {fmtDate(rec.startDate)}
                          {rec.endDate ? ` até ${fmtDate(rec.endDate)}` : ''}. Categoria {rec.category}.
                          {typeof rec.generatedCount === 'number' && ` ${rec.generatedCount} ${rec.generatedCount === 1 ? 'lançamento gerado' : 'lançamentos gerados'}.`}
                        </p>
                      </div>
                      <SignedValue type={rec.type} value={rec.value} className="text-sm" />
                      {rec.status !== 'cancelled' && (
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => changeStatus(rec, rec.status === 'active' ? 'paused' : 'active')}
                            className={cn('btn-outline min-h-11 disabled:opacity-60', focusRing)}
                          >
                            {busy ? <Spinner /> : rec.status === 'active' ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
                            {rec.status === 'active' ? 'Pausar' : 'Retomar'}
                            <span className="sr-only"> {rec.description}</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setToCancel(rec)}
                            className={cn('btn-ghost min-h-11 text-red-700 dark:text-red-400 disabled:opacity-60', focusRing)}
                          >
                            <XCircle size={15} aria-hidden="true" /> Cancelar<span className="sr-only"> {rec.description}</span>
                          </button>
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        </>
      )}

      <ConfirmDialog
        open={!!toCancel}
        title="Cancelar esta recorrência?"
        confirmLabel="Cancelar recorrência"
        busyLabel="Cancelando…"
        cancelLabel="Manter"
        danger
        busy={!!toCancel && busyId === toCancel.id}
        onConfirm={() => toCancel && changeStatus(toCancel, 'cancelled')}
        onClose={() => setToCancel(null)}
      >
        {toCancel && (
          <p>
            &ldquo;{toCancel.description}&rdquo; não vai gerar novos lançamentos. Os que já foram gerados continuam no livro caixa.
            Uma recorrência cancelada não pode ser reativada; para voltar, crie outra. Se quiser só dar uma pausa, use Pausar.
          </p>
        )}
      </ConfirmDialog>
    </LivroCaixaShell>
  )
}
