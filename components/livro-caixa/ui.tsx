'use client'

import Link from 'next/link'
import { AlertCircle, ArrowDownLeft, ArrowUpRight, CheckCircle2, Info, Loader2, Lock, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { EntryStatus, EntryType } from './api'
import { statusLabel, TYPE_LABEL } from './api'

/** Cores do módulo: classes da paleta do Tailwind com contraste AA no tema claro e escuro. */
export const tone = {
  revenue: 'text-emerald-700 dark:text-emerald-400',
  expense: 'text-red-700 dark:text-red-400',
  pending: 'text-amber-700 dark:text-amber-400',
  muted: 'text-muted-foreground',
} as const

export const toneBg = {
  revenue: 'bg-emerald-500/10',
  expense: 'bg-red-500/10',
  pending: 'bg-amber-500/10',
  muted: 'bg-muted',
} as const

export const focusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--primary)] focus-visible:ring-offset-2 focus-visible:ring-offset-background'

export const inputCls = 'input-field min-h-11 aria-[invalid=true]:border-red-600 dark:aria-[invalid=true]:border-red-400'
export const labelCls = 'block text-sm font-medium text-foreground mb-1.5'

export function Spinner({ className }: { className?: string }) {
  return <Loader2 size={16} className={cn('animate-spin motion-reduce:animate-none', className)} aria-hidden="true" />
}

interface FieldProps {
  id: string
  label: string
  error?: string
  hint?: string
  required?: boolean
  className?: string
  children: React.ReactNode
}

/** Label visível + campo + dica + erro logo abaixo (ligado por aria-describedby no campo). */
export function Field({ id, label, error, hint, required, className, children }: FieldProps) {
  return (
    <div className={className}>
      <label htmlFor={id} className={labelCls}>
        {label}
        {required && <span className={tone.expense} aria-hidden="true"> *</span>}
      </label>
      {children}
      {hint && !error && <p id={`${id}-hint`} className="mt-1 text-xs text-muted-foreground">{hint}</p>}
      {error && (
        <p id={`${id}-error`} role="alert" className={cn('mt-1 text-xs font-medium flex items-start gap-1', tone.expense)}>
          <AlertCircle size={13} className="mt-px shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}
    </div>
  )
}

/** Props de acessibilidade para o campo dentro de <Field>. */
export function describedBy(id: string, error?: string, hint?: string) {
  return {
    id,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? `${id}-error` : hint ? `${id}-hint` : undefined,
  }
}

export function TypeTag({ type }: { type: EntryType }) {
  const Icon = type === 'revenue' ? ArrowDownLeft : ArrowUpRight
  return (
    <span className={cn('inline-flex items-center gap-1 text-xs font-semibold', tone[type])}>
      <Icon size={13} aria-hidden="true" />
      {TYPE_LABEL[type]}
    </span>
  )
}

export function StatusPill({ status, type }: { status: EntryStatus; type: EntryType }) {
  const key = status === 'pending' ? 'pending' : status === 'cancelled' ? 'muted' : type
  return (
    <span className={cn('inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold whitespace-nowrap', tone[key], toneBg[key])}>
      {statusLabel(status, type)}
    </span>
  )
}

/** Valor com sinal, cor e ícone (a cor nunca é a única pista). */
export function SignedValue({ type, value, status, className }: { type: EntryType; value: string; status?: EntryStatus; className?: string }) {
  const n = Number(value)
  const text = Number.isFinite(n) ? new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(n) : value
  return (
    <span className={cn('font-semibold tabular-nums whitespace-nowrap', status === 'cancelled' ? 'text-muted-foreground line-through' : tone[type], className)}>
      <span className="sr-only">{type === 'revenue' ? 'Entrada de ' : 'Saída de '}</span>
      <span aria-hidden="true">{type === 'revenue' ? '+ ' : '− '}</span>
      {text}
    </span>
  )
}

interface EmptyStateProps {
  icon: LucideIcon
  title: string
  text: string
  action?: React.ReactNode
}

export function EmptyState({ icon: Icon, title, text, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center text-center py-12 px-6">
      <div className="h-12 w-12 rounded-2xl flex items-center justify-center bg-muted mb-4">
        <Icon size={22} className="text-muted-foreground" aria-hidden="true" />
      </div>
      <p className="text-base font-semibold text-foreground">{title}</p>
      <p className="mt-1 text-sm text-muted-foreground max-w-sm">{text}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export function Notice({ kind, children, className }: { kind: 'error' | 'success' | 'info' | 'warning'; children: React.ReactNode; className?: string }) {
  const map = {
    error: { Icon: AlertCircle, cls: cn(tone.expense, toneBg.expense) },
    success: { Icon: CheckCircle2, cls: cn(tone.revenue, toneBg.revenue) },
    warning: { Icon: AlertCircle, cls: cn(tone.pending, toneBg.pending) },
    info: { Icon: Info, cls: 'text-foreground bg-muted' },
  }[kind]
  return (
    <div
      role={kind === 'error' ? 'alert' : 'status'}
      className={cn('flex items-start gap-2 rounded-xl px-3.5 py-3 text-sm', map.cls, className)}
    >
      <map.Icon size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}

export function LegalNotice({ className }: { className?: string }) {
  return (
    <p className={cn('flex items-start gap-2 text-xs text-muted-foreground leading-relaxed', className)}>
      <Info size={14} className="mt-px shrink-0" aria-hidden="true" />
      O Livro Caixa MEI é uma ferramenta de organização e não substitui a orientação de um contador.
      O limite anual exibido é informativo.
    </p>
  )
}

/** Convite de upgrade para recurso Pro+ (usado também quando a API responde PLAN_REQUIRED). */
export function PlanUpsell({ feature, message, compact }: { feature: string; message?: string; compact?: boolean }) {
  return (
    <div className={cn('glass-card-elevated flex gap-3', compact ? 'p-4 items-center flex-wrap' : 'p-5 items-start')}>
      <div className="h-10 w-10 rounded-xl bg-muted flex items-center justify-center shrink-0">
        <Lock size={18} className="text-muted-foreground" aria-hidden="true" />
      </div>
      <div className="flex-1 min-w-[12rem]">
        <p className="text-sm font-semibold text-foreground">{feature} está disponível a partir do plano Pro</p>
        <p className="text-sm text-muted-foreground mt-0.5">{message ?? 'O livro caixa básico continua liberado no seu plano.'}</p>
      </div>
      <Link href="/dashboard/assinatura" className={cn('btn-primary min-h-11', focusRing)}>
        Ver planos
      </Link>
    </div>
  )
}

export function SectionTitle({ title, text, action }: { title: string; text?: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 flex-wrap">
      <div className="min-w-0">
        <h2 className="text-base font-bold text-foreground">{title}</h2>
        {text && <p className="text-sm text-muted-foreground mt-0.5">{text}</p>}
      </div>
      {action}
    </div>
  )
}
