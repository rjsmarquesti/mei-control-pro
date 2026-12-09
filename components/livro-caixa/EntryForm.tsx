'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowDownLeft, ArrowUpRight } from 'lucide-react'
import { otherFieldErrors, useFocusFirstInvalid } from './useFocusFirstInvalid'
import { cn } from '@/lib/utils'
import { todaySP } from '@/lib/livro-caixa/dates'
import {
  fieldErrors, lcRequest, moneyToInput, PAYMENT_METHODS, statusLabel,
  type ApiError, type Entry, type EntryStatus, type EntryType,
} from './api'
import { describedBy, Field, focusRing, inputCls, Notice, Spinner, tone, toneBg } from './ui'
import { useCategories } from './useCategories'

interface FormState {
  type: EntryType
  description: string
  value: string
  date: string
  status: EntryStatus
  category: string
  paymentMethod: string
  counterparty: string
  documentNumber: string
  competence: string // AAAA-MM
  notes: string
}

function fromEntry(e: Entry): FormState {
  return {
    type: e.type,
    description: e.description,
    value: moneyToInput(e.value),
    date: e.date,
    status: e.status,
    category: e.category,
    paymentMethod: e.paymentMethod ?? '',
    counterparty: e.counterparty ?? '',
    documentNumber: e.documentNumber ?? '',
    competence: e.competence ? e.competence.slice(0, 7) : '',
    notes: e.notes ?? '',
  }
}

function blank(type: EntryType): FormState {
  return {
    type, description: '', value: '', date: todaySP(), status: 'completed', category: '',
    paymentMethod: '', counterparty: '', documentNumber: '', competence: '', notes: '',
  }
}

interface EntryFormProps {
  initial?: Entry
  defaultType?: EntryType
  onSaved?: (entry: Entry) => void
  /** Rodapé extra ao lado do botão salvar (ex.: excluir). */
  extraActions?: React.ReactNode
}

export function EntryForm({ initial, defaultType = 'revenue', onSaved, extraActions }: EntryFormProps) {
  const isEdit = !!initial
  const [form, setForm] = useState<FormState>(() => (initial ? fromEntry(initial) : blank(defaultType)))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const [savedMsg, setSavedMsg] = useState('')
  const descRef = useRef<HTMLInputElement>(null)
  const { items: categories, loading: catLoading, error: catError } = useCategories(false)

  const errs = fieldErrors(error)
  const formRef = useFocusFirstInvalid(error)
  const extraErrors = otherFieldErrors(error, ['description', 'value', 'date', 'status', 'category', 'paymentMethod', 'counterparty', 'documentNumber', 'competence', 'notes'])
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => {
    setForm(f => ({ ...f, [k]: v }))
    setSavedMsg('')
  }

  const options = useMemo(() => {
    const names = categories.filter(c => c.type === form.type).map(c => c.name)
    if (form.category && !names.includes(form.category)) names.unshift(form.category)
    return names
  }, [categories, form.type, form.category])

  // categoria inicial: a primeira do tipo escolhido (ou mantém a atual se existir no tipo)
  useEffect(() => {
    if (catLoading || form.category) return
    const first = categories.find(c => c.type === form.type)
    if (first) setForm(f => (f.category ? f : { ...f, category: first.name }))
  }, [catLoading, categories, form.type, form.category])

  const changeType = (t: EntryType) => {
    if (t === form.type) return
    const first = categories.find(c => c.type === t)
    setForm(f => ({ ...f, type: t, category: first?.name ?? '' }))
    setSavedMsg('')
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (saving) return
    setSaving(true)
    setError(null)
    setSavedMsg('')
    const body = {
      type: form.type,
      description: form.description,
      value: form.value,
      date: form.date,
      status: form.status,
      category: form.category || undefined,
      paymentMethod: form.paymentMethod,
      counterparty: form.counterparty,
      documentNumber: form.documentNumber,
      notes: form.notes,
      competence: form.competence ? `${form.competence}-01` : (isEdit ? '' : undefined),
    }
    const r = isEdit
      ? await lcRequest<Entry>(`/api/livro-caixa/entries/${initial!.id}`, { method: 'PUT', json: body })
      : await lcRequest<Entry>('/api/livro-caixa/entries', { method: 'POST', json: body })
    setSaving(false)
    if (!r.ok) { setError(r.error); return }
    if (isEdit) {
      setForm(fromEntry(r.data))
      setSavedMsg('Alterações salvas.')
    } else {
      setForm(f => ({ ...blank(f.type), date: f.date, status: f.status, category: f.category, paymentMethod: f.paymentMethod }))
      setSavedMsg(`Lançamento "${r.data.description}" salvo.`)
      descRef.current?.focus()
    }
    onSaved?.(r.data)
  }

  const generalError = error && (!error.details || error.details.length === 0) ? error : null

  return (
    <form ref={formRef} onSubmit={submit} noValidate className="space-y-5">
      <fieldset>
        <legend className="block text-sm font-medium text-foreground mb-1.5">Tipo de lançamento</legend>
        <div className="grid grid-cols-2 gap-2">
          {(['revenue', 'expense'] as const).map(t => {
            const active = form.type === t
            const Icon = t === 'revenue' ? ArrowDownLeft : ArrowUpRight
            return (
              <label
                key={t}
                className={cn(
                  'flex items-center justify-center gap-2 min-h-11 rounded-xl border text-sm font-semibold cursor-pointer transition-colors duration-150',
                  'has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[color:var(--primary)]',
                  active ? cn('border-transparent', tone[t], toneBg[t]) : 'border-border text-muted-foreground hover:bg-muted/60',
                )}
              >
                <input type="radio" name="lc-type" value={t} checked={active} onChange={() => changeType(t)} className="sr-only" />
                <Icon size={16} aria-hidden="true" />
                {t === 'revenue' ? 'Entrada (dinheiro que entra)' : 'Saída (dinheiro que sai)'}
              </label>
            )
          })}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="lc-description" label="Descrição" required error={errs.description} className="sm:col-span-2">
          <input
            ref={descRef}
            {...describedBy('lc-description', errs.description)}
            type="text"
            maxLength={200}
            value={form.description}
            onChange={e => set('description', e.target.value)}
            placeholder={form.type === 'revenue' ? 'Ex.: Venda para Maria' : 'Ex.: Conta de energia'}
            className={inputCls}
            required
          />
        </Field>

        <Field id="lc-value" label="Valor (R$)" required error={errs.value} hint="Use vírgula para os centavos. Ex.: 1.234,50">
          <input
            {...describedBy('lc-value', errs.value, 'hint')}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={form.value}
            onChange={e => set('value', e.target.value)}
            placeholder="0,00"
            className={cn(inputCls, 'tabular-nums')}
            required
          />
        </Field>

        <Field id="lc-date" label={form.status === 'pending' ? 'Data de vencimento' : form.type === 'revenue' ? 'Data do recebimento' : 'Data do pagamento'} required error={errs.date}>
          <input
            {...describedBy('lc-date', errs.date)}
            type="date"
            value={form.date}
            onChange={e => set('date', e.target.value)}
            className={inputCls}
            required
          />
        </Field>

        <Field id="lc-status" label="Situação" error={errs.status} hint="Só o que já foi pago ou recebido entra no saldo do caixa.">
          <select
            {...describedBy('lc-status', errs.status, 'hint')}
            value={form.status}
            onChange={e => set('status', e.target.value as EntryStatus)}
            className={inputCls}
          >
            {(['completed', 'pending', 'cancelled'] as const).map(s => (
              <option key={s} value={s}>{statusLabel(s, form.type)}</option>
            ))}
          </select>
        </Field>

        <Field id="lc-category" label="Categoria" error={errs.category || (catError ? 'Não foi possível carregar as categorias. Digite o nome.' : undefined)}>
          {catError ? (
            <input
              {...describedBy('lc-category', errs.category || 'x')}
              type="text"
              maxLength={80}
              value={form.category}
              onChange={e => set('category', e.target.value)}
              className={inputCls}
            />
          ) : (
            <select
              {...describedBy('lc-category', errs.category)}
              value={form.category}
              onChange={e => set('category', e.target.value)}
              className={inputCls}
              disabled={catLoading}
            >
              {catLoading && <option value="">Carregando…</option>}
              {!catLoading && options.length === 0 && <option value="">Outros</option>}
              {options.map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          )}
        </Field>

        <Field id="lc-payment" label="Forma de pagamento" error={errs.paymentMethod}>
          <input
            {...describedBy('lc-payment', errs.paymentMethod)}
            type="text"
            list="lc-payment-list"
            maxLength={40}
            value={form.paymentMethod}
            onChange={e => set('paymentMethod', e.target.value)}
            placeholder="Ex.: Pix"
            className={inputCls}
          />
          <datalist id="lc-payment-list">
            {PAYMENT_METHODS.map(p => <option key={p} value={p} />)}
          </datalist>
        </Field>

        <Field id="lc-counterparty" label={form.type === 'revenue' ? 'Cliente' : 'Fornecedor'} error={errs.counterparty}>
          <input
            {...describedBy('lc-counterparty', errs.counterparty)}
            type="text"
            maxLength={120}
            value={form.counterparty}
            onChange={e => set('counterparty', e.target.value)}
            className={inputCls}
          />
        </Field>

        <Field id="lc-document" label="Nº do documento" error={errs.documentNumber} hint="Nota fiscal, recibo ou boleto (opcional).">
          <input
            {...describedBy('lc-document', errs.documentNumber, 'hint')}
            type="text"
            maxLength={60}
            value={form.documentNumber}
            onChange={e => set('documentNumber', e.target.value)}
            className={inputCls}
          />
        </Field>

        <Field id="lc-competence" label="Mês de referência" error={errs.competence} hint="Opcional. Use quando o pagamento for de outro mês (ex.: aluguel de março pago em abril).">
          <input
            {...describedBy('lc-competence', errs.competence, 'hint')}
            type="month"
            value={form.competence}
            onChange={e => set('competence', e.target.value)}
            className={inputCls}
          />
        </Field>

        <Field id="lc-notes" label="Observações" error={errs.notes} className="sm:col-span-2">
          <textarea
            {...describedBy('lc-notes', errs.notes)}
            rows={3}
            maxLength={1000}
            value={form.notes}
            onChange={e => set('notes', e.target.value)}
            className={cn(inputCls, 'resize-y')}
          />
        </Field>
      </div>

      {generalError && (
        <Notice kind="error">
          {generalError.message}
          {generalError.status === 403 && (
            <> <Link href="/dashboard/assinatura" className="underline font-semibold">Ver planos</Link></>
          )}
        </Notice>
      )}
      {extraErrors.length > 0 && <Notice kind="error">{extraErrors.join(' ')}</Notice>}
      {savedMsg && (
        <Notice kind="success">
          {savedMsg}{' '}
          {!isEdit && <Link href="/dashboard/livro-caixa/movimentacoes" className="underline font-semibold">Ver movimentações</Link>}
        </Notice>
      )}

      <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2 pt-1">
        <div className="flex gap-2">{extraActions}</div>
        <button type="submit" disabled={saving} aria-busy={saving || undefined} className={cn('btn-primary min-h-11 disabled:opacity-60 disabled:cursor-not-allowed', focusRing)}>
          {saving && <Spinner />}
          {saving ? 'Salvando…' : isEdit ? 'Salvar alterações' : 'Salvar lançamento'}
        </button>
      </div>
    </form>
  )
}
