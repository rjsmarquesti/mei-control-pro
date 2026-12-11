'use client'

export const dynamic = 'force-dynamic'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Building2 } from 'lucide-react'
import { otherFieldErrors, useFocusFirstInvalid } from '@/components/livro-caixa/useFocusFirstInvalid'
import { LivroCaixaShell } from '@/components/livro-caixa/LivroCaixaShell'
import { describedBy, EmptyState, Field, focusRing, inputCls, LegalNotice, Notice, Spinner } from '@/components/livro-caixa/ui'
import { fieldErrors, lcRequest, moneyToInput, type ApiError } from '@/components/livro-caixa/api'
import { Skeleton } from '@/components/ui/SkeletonCard'
import { cn } from '@/lib/utils'

interface Profile {
  tradeName: string | null
  ownerName: string | null
  phone: string | null
  email: string | null
  mainActivity: string | null
  categoryLabel: string | null
  annualLimit: string | null
  limitSource: string | null
  limitSourceDate: string | null
  openingBalance: string
  openingBalanceDate: string | null
}

type Form = Record<keyof Profile, string>
type ProfileResponse = Profile & { cnpj: string | null }

const toForm = (p: Profile): Form => ({
  tradeName: p.tradeName ?? '',
  ownerName: p.ownerName ?? '',
  phone: p.phone ?? '',
  email: p.email ?? '',
  mainActivity: p.mainActivity ?? '',
  categoryLabel: p.categoryLabel ?? '',
  annualLimit: moneyToInput(p.annualLimit),
  limitSource: p.limitSource ?? '',
  limitSourceDate: p.limitSourceDate ?? '',
  openingBalance: p.openingBalance === '0.00' ? '' : moneyToInput(p.openingBalance),
  openingBalanceDate: p.openingBalanceDate ?? '',
})

export default function EmpresaPage() {
  const [form, setForm] = useState<Form | null>(null)
  const [cnpj, setCnpj] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<ApiError | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    lcRequest<ProfileResponse>('/api/livro-caixa/business-profile').then(r => {
      if (r.ok) { setForm(toForm(r.data)); setCnpj(r.data.cnpj) }
      else setLoadError(r.error)
    })
  }, [])

  const set = (k: keyof Form, v: string) => { setForm(f => (f ? { ...f, [k]: v } : f)); setSaved(false) }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!form || saving) return
    setSaving(true)
    setError(null)
    setSaved(false)
    const body = {
      ...form,
      openingBalance: form.openingBalance.trim() === '' ? '0' : form.openingBalance,
      // vazio = não enviar: ao mudar o limite, o servidor registra a data de hoje
      limitSourceDate: form.limitSourceDate || undefined,
    }
    const r = await lcRequest<Profile>('/api/livro-caixa/business-profile', { method: 'PUT', json: body })
    setSaving(false)
    if (!r.ok) {
      // A API devolve "fonte obrigatória" sem details.field; leva a mensagem para o campo certo.
      const semFonte = r.error.status === 400 && !r.error.details?.length && form.annualLimit.trim() !== '' && form.limitSource.trim() === ''
      setError(semFonte ? { ...r.error, details: [{ field: 'limitSource', message: r.error.message }] } : r.error)
      return
    }
    setForm(toForm(r.data))
    setSaved(true)
  }

  const errs = fieldErrors(error)
  const formRef = useFocusFirstInvalid(error)
  const extraErrors = form ? otherFieldErrors(error, Object.keys(form)) : []
  const text = (k: keyof Form, label: string, opts: { max: number; type?: string; hint?: string; autoComplete?: string; className?: string }) => (
    <Field id={`emp-${k}`} label={label} error={errs[k]} hint={opts.hint} className={opts.className}>
      <input
        {...describedBy(`emp-${k}`, errs[k], opts.hint)}
        type={opts.type ?? 'text'}
        maxLength={opts.max}
        autoComplete={opts.autoComplete}
        value={form?.[k] ?? ''}
        onChange={e => set(k, e.target.value)}
        className={inputCls}
      />
    </Field>
  )

  return (
    <LivroCaixaShell title="Perfil da empresa" description="Dados que aparecem nos relatórios e o ponto de partida do caixa.">
      {loadError ? (
        <div className="glass-card">
          <EmptyState icon={Building2} title="Não foi possível carregar o perfil" text={loadError.message} />
        </div>
      ) : !form ? (
        <div className="glass-card p-6 space-y-4 max-w-3xl" aria-busy="true" aria-label="Carregando perfil">
          {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-11 w-full" />)}
        </div>
      ) : (
        <form ref={formRef} onSubmit={save} noValidate className="space-y-4 max-w-3xl">
          <fieldset className="glass-card p-5 sm:p-6">
            <legend className="sr-only">Dados do negócio</legend>
            <h2 className="text-base font-bold text-foreground mb-4">Dados do negócio</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              {text('tradeName', 'Nome fantasia', { max: 120, autoComplete: 'organization' })}
              {text('ownerName', 'Responsável', { max: 120, autoComplete: 'name' })}
              {text('phone', 'Telefone', { max: 30, type: 'tel', autoComplete: 'tel' })}
              {text('email', 'E-mail', { max: 160, type: 'email', autoComplete: 'email' })}
              {text('mainActivity', 'Atividade principal', { max: 160, className: 'sm:col-span-2', hint: 'Ex.: Manicure, venda de doces, conserto de celulares.' })}
              {text('categoryLabel', 'Categoria do MEI', { max: 60, hint: 'Ex.: Comércio, Serviços, Indústria.' })}
              <div className="sm:col-span-2">
                <p className="text-sm font-medium text-foreground">CNPJ</p>
                <p className="text-sm text-foreground mt-1">{cnpj || 'Não informado'}</p>
                <Link href="/dashboard/perfil" className={cn('inline-flex min-h-11 items-center text-sm underline underline-offset-4 text-muted-foreground hover:text-foreground rounded', focusRing)}>
                  {cnpj ? 'Alterar no seu Perfil' : 'Informar no seu Perfil'}
                </Link>
              </div>
            </div>
          </fieldset>

          <fieldset className="glass-card p-5 sm:p-6">
            <legend className="sr-only">Saldo inicial</legend>
            <h2 className="text-base font-bold text-foreground">Saldo inicial do caixa</h2>
            <p className="text-sm text-muted-foreground mt-0.5 mb-4">Quanto dinheiro o negócio tinha no dia em que você começou a usar o livro caixa.</p>
            <div className="grid gap-4 sm:grid-cols-2">
              {text('openingBalance', 'Saldo inicial (R$)', { max: 20, hint: 'Pode ser negativo. Deixe em branco para zero.' })}
              {text('openingBalanceDate', 'Data do saldo inicial', { max: 10, type: 'date' })}
            </div>
          </fieldset>

          <fieldset className="glass-card p-5 sm:p-6">
            <legend className="sr-only">Limite anual</legend>
            <h2 className="text-base font-bold text-foreground">Limite anual de faturamento</h2>
            <p className="text-sm text-muted-foreground mt-0.5 mb-4">
              Confira o valor vigente em fonte oficial (por exemplo, o Portal do Empreendedor) e registre de onde tirou a informação.
              O painel compara o que você recebeu no ano com esse valor.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              {text('annualLimit', 'Limite anual (R$)', { max: 20 })}
              {text('limitSourceDate', 'Data da consulta', { max: 10, type: 'date', hint: 'Se ficar em branco ao mudar o limite, usamos a data de hoje.' })}
              {text('limitSource', 'Fonte consultada', { max: 200, className: 'sm:col-span-2', hint: 'Obrigatória ao informar ou mudar o limite. Ex.: gov.br/empresas-e-negocios.' })}
            </div>
          </fieldset>

          {error && !error.details?.length && <Notice kind="error">{error.message}</Notice>}
          {extraErrors.length > 0 && <Notice kind="error">{extraErrors.join(' ')}</Notice>}
          {saved && <Notice kind="success">Perfil salvo.</Notice>}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <LegalNotice />
            <button type="submit" disabled={saving} aria-busy={saving || undefined} className={cn('btn-primary min-h-11 disabled:opacity-60 disabled:cursor-not-allowed', focusRing)}>
              {saving && <Spinner />}
              {saving ? 'Salvando…' : 'Salvar perfil'}
            </button>
          </div>
        </form>
      )}
    </LivroCaixaShell>
  )
}
