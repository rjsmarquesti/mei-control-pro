'use client'

export const dynamic = 'force-dynamic'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { motion } from 'framer-motion'
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, BookOpen, Clock, Gauge, PieChart, Plus, RefreshCw } from 'lucide-react'
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { LivroCaixaShell } from '@/components/livro-caixa/LivroCaixaShell'
import { EmptyState, focusRing, inputCls, LegalNotice, Notice, tone, toneBg } from '@/components/livro-caixa/ui'
import { fmtDate, fmtMoney, lcRequest, monthLong, monthShort, type ApiError } from '@/components/livro-caixa/api'
import { Skeleton } from '@/components/ui/SkeletonCard'
import { todaySP } from '@/lib/livro-caixa/dates'
import { cn } from '@/lib/utils'

interface DashboardData {
  asOf: string
  balance: string
  month: {
    from: string; to: string; previousBalance: string; revenues: string; expenses: string; netCash: string; finalBalance: string
    pendingRevenues: string; pendingExpenses: string
    competence: { revenues: string; expenses: string; result: string }
  }
  pending: { count: number; revenues: string; expenses: string }
  evolution: { month: string; revenues: string; expenses: string; result: string }[]
  expensesByCategory: { category: string; total: string }[]
  limit: {
    year: number; annualRevenue: string; annualLimit: string | null; percent: number | null
    level: 'unset' | 'ok' | 'attention' | 'critical' | 'exceeded'; source: string | null; sourceDate: string | null
  }
  truncated: boolean
}

// Mesmas cores dos gráficos de receita/despesa já existentes no app (RevenueExpenseChart).
const CHART = { revenue: '#10B981', expense: '#EF4444' }

const LIMIT_TEXT: Record<DashboardData['limit']['level'], { title: string; text: string; kind: keyof typeof tone }> = {
  unset: { title: 'Limite anual não informado', text: 'Informe o limite anual e a fonte consultada no perfil da empresa para acompanhar o faturamento.', kind: 'muted' },
  ok: { title: 'Faturamento dentro do limite', text: 'Você está abaixo de 75% do limite anual informado.', kind: 'revenue' },
  attention: { title: 'Atenção ao limite anual', text: 'O faturamento passou de 75% do limite informado. Vale conversar com um contador.', kind: 'pending' },
  critical: { title: 'Perto do limite anual', text: 'O faturamento passou de 90% do limite informado. Procure um contador.', kind: 'expense' },
  exceeded: { title: 'Limite anual ultrapassado', text: 'O faturamento informado passou do limite anual. Procure um contador para saber o que fazer.', kind: 'expense' },
}

function MoneyTooltip({ active, payload, label }: { active?: boolean; payload?: { name: string; value: number; color: string }[]; label?: string }) {
  if (!active || !payload?.length || !label) return null
  return (
    <div className="glass-card-elevated p-3 text-xs min-w-[11rem]">
      <p className="font-semibold text-foreground mb-1.5">{monthLong(label)}</p>
      {payload.map(p => (
        <p key={p.name} className="flex justify-between gap-4">
          <span className="text-muted-foreground">{p.name}</span>
          <span className="font-semibold text-foreground tabular-nums">{fmtMoney(String(p.value))}</span>
        </p>
      ))}
    </div>
  )
}

function Stat({ label, value, icon: Icon, toneKey, children }: {
  label: string; value: string; icon: typeof ArrowDownLeft; toneKey: keyof typeof tone; children?: React.ReactNode
}) {
  return (
    <div className="glass-card p-4 sm:p-5 min-w-0">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <span className={cn('h-7 w-7 rounded-lg flex items-center justify-center shrink-0', toneBg[toneKey])}>
          <Icon size={15} className={tone[toneKey]} aria-hidden="true" />
        </span>
        {label}
      </div>
      <p className={cn('mt-2 text-xl font-bold tabular-nums truncate', toneKey === 'muted' ? 'text-foreground' : tone[toneKey])}>{value}</p>
      {children && <div className="mt-1 text-xs text-muted-foreground">{children}</div>}
    </div>
  )
}

export default function LivroCaixaPainelPage() {
  const [month, setMonth] = useState('')
  const [data, setData] = useState<DashboardData | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => { setMonth(todaySP().slice(0, 7)) }, [])

  const load = useCallback(async (m: string) => {
    setLoading(true)
    const r = await lcRequest<DashboardData>(`/api/livro-caixa/dashboard?month=${encodeURIComponent(m)}`)
    if (r.ok) { setData(r.data); setError(null) } else setError(r.error)
    setLoading(false)
  }, [])

  useEffect(() => { if (/^\d{4}-\d{2}$/.test(month)) void load(month) }, [month, load])

  const chartData = data?.evolution.map(e => ({ month: e.month, Receitas: Number(e.revenues), Despesas: Number(e.expenses), Resultado: Number(e.result) })) ?? []
  const hasMovement = !!data && (
    data.balance !== '0.00' || data.pending.count > 0 || data.limit.annualRevenue !== '0.00'
    || data.evolution.some(e => e.revenues !== '0.00' || e.expenses !== '0.00')
  )
  const maxCat = data?.expensesByCategory.length ? Math.max(...data.expensesByCategory.map(c => Number(c.total))) : 0
  const limitInfo = data ? LIMIT_TEXT[data.limit.level] : null
  const balanceNegative = data?.balance.startsWith('-')

  return (
    <LivroCaixaShell
      title="Painel do caixa"
      description="Quanto dinheiro o negócio tem agora e o que entrou e saiu no mês."
      actions={
        <>
          <Link href="/dashboard/livro-caixa/movimentacoes/nova?tipo=entrada" className={cn('btn-primary min-h-11', focusRing)}>
            <Plus size={16} aria-hidden="true" /> Novo lançamento
          </Link>
        </>
      }
    >
      {error && (
        <Notice kind="error">
          {error.message}{' '}
          <button type="button" onClick={() => load(month)} className={cn('underline font-semibold rounded', focusRing)}>Tentar de novo</button>
        </Notice>
      )}

      {!data && loading ? (
        <div className="space-y-4" aria-busy="true" aria-label="Carregando painel">
          <Skeleton className="h-36 w-full rounded-2xl" />
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}
          </div>
          <Skeleton className="h-72 w-full rounded-2xl" />
        </div>
      ) : data ? (
        <div className={cn('space-y-4 transition-opacity duration-150', loading && 'opacity-60')}>
          {/* Saldo de caixa: o número principal da tela */}
          <motion.section
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25 }}
            aria-labelledby="lc-balance-title"
            className="glass-card p-5 sm:p-6 grid gap-5 lg:grid-cols-[1fr_auto] lg:items-end"
          >
            <div className="min-w-0">
              <h2 id="lc-balance-title" className="text-sm font-medium text-muted-foreground">Saldo em caixa hoje</h2>
              <p className={cn('mt-1 text-4xl sm:text-5xl font-bold tracking-tight tabular-nums break-words', balanceNegative ? tone.expense : 'text-foreground')}>
                {fmtMoney(data.balance)}
              </p>
              <p className="mt-2 text-sm text-muted-foreground max-w-xl">
                Conta só o que já foi pago ou recebido até {fmtDate(data.asOf)}. Lançamentos pendentes ficam em contas a pagar e a receber; cancelados não entram.
              </p>
            </div>
            <div className="min-w-0">
              <label htmlFor="lc-month" className="block text-sm font-medium text-foreground mb-1.5">Mês exibido</label>
              <input
                id="lc-month"
                type="month"
                value={month}
                onChange={e => e.target.value && setMonth(e.target.value)}
                className={cn(inputCls, 'w-full lg:w-48')}
              />
            </div>
          </motion.section>

          {data.truncated && (
            <Notice kind="warning">Há lançamentos demais para calcular tudo de uma vez; os números podem estar incompletos.</Notice>
          )}

          {!hasMovement && (
            <div className="glass-card">
              <EmptyState
                icon={BookOpen}
                title="Nenhum lançamento ainda"
                text="Comece registrando o saldo inicial no perfil da empresa e depois as entradas e saídas do dia a dia."
                action={
                  <div className="flex flex-wrap gap-2 justify-center">
                    <Link href="/dashboard/livro-caixa/movimentacoes/nova" className={cn('btn-primary min-h-11', focusRing)}><Plus size={16} aria-hidden="true" /> Novo lançamento</Link>
                    <Link href="/dashboard/livro-caixa/empresa" className={cn('btn-outline min-h-11', focusRing)}>Informar saldo inicial</Link>
                  </div>
                }
              />
            </div>
          )}

          <section aria-label={`Resumo de ${monthLong(month)}`} className="grid grid-cols-1 min-[420px]:grid-cols-2 lg:grid-cols-4 gap-3">
            <Stat label={`Entradas em ${monthShort(month)}`} value={fmtMoney(data.month.revenues)} icon={ArrowDownLeft} toneKey="revenue">
              Recebidas no mês
            </Stat>
            <Stat label={`Saídas em ${monthShort(month)}`} value={fmtMoney(data.month.expenses)} icon={ArrowUpRight} toneKey="expense">
              Pagas no mês
            </Stat>
            <Stat label="Saldo no fim do mês" value={fmtMoney(data.month.finalBalance)} icon={Gauge} toneKey="muted">
              Começou o mês com {fmtMoney(data.month.previousBalance)}
            </Stat>
            <Link
              href="/dashboard/livro-caixa/movimentacoes?status=pending&sort=date_asc"
              className={cn('glass-card p-4 sm:p-5 min-w-0 block hover:bg-muted/40 transition-colors', focusRing)}
            >
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <span className={cn('h-7 w-7 rounded-lg flex items-center justify-center shrink-0', toneBg.pending)}>
                  <Clock size={15} className={tone.pending} aria-hidden="true" />
                </span>
                Contas pendentes
              </div>
              <p className={cn('mt-2 text-xl font-bold tabular-nums', tone.pending)}>{data.pending.count}</p>
              <div className="mt-1 text-xs text-muted-foreground space-y-0.5">
                <p>A receber: <span className="tabular-nums">{fmtMoney(data.pending.revenues)}</span></p>
                <p>A pagar: <span className="tabular-nums">{fmtMoney(data.pending.expenses)}</span></p>
              </div>
            </Link>
          </section>

          {limitInfo && (
            <section aria-labelledby="lc-limit-title" className="glass-card p-5">
              <div className="flex items-start gap-3">
                <span className={cn('h-9 w-9 rounded-xl flex items-center justify-center shrink-0', toneBg[limitInfo.kind])}>
                  {data.limit.level === 'ok' || data.limit.level === 'unset'
                    ? <Gauge size={18} className={tone[limitInfo.kind]} aria-hidden="true" />
                    : <AlertTriangle size={18} className={tone[limitInfo.kind]} aria-hidden="true" />}
                </span>
                <div className="min-w-0 flex-1">
                  <h2 id="lc-limit-title" className="text-base font-bold text-foreground">{limitInfo.title}</h2>
                  <p className="text-sm text-muted-foreground mt-0.5">{limitInfo.text}</p>
                </div>
              </div>

              <div className="mt-4 grid gap-1 text-sm">
                <p className="text-foreground">
                  Faturamento de {data.limit.year} (recebido e a receber, por mês de referência): <strong className="tabular-nums">{fmtMoney(data.limit.annualRevenue)}</strong>
                  {data.limit.annualLimit && <> de <span className="tabular-nums">{fmtMoney(data.limit.annualLimit)}</span></>}
                </p>
              </div>

              {data.limit.percent !== null && (
                <div className="mt-3">
                  <div
                    role="progressbar"
                    aria-label="Uso do limite anual"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.min(100, Math.round(data.limit.percent))}
                    aria-valuetext={`${data.limit.percent.toLocaleString('pt-BR')}% do limite`}
                    className="h-2.5 w-full rounded-full bg-muted overflow-hidden"
                  >
                    <div
                      className={cn('h-full rounded-full', data.limit.level === 'ok' ? 'bg-emerald-500' : data.limit.level === 'attention' ? 'bg-amber-500' : 'bg-red-500')}
                      style={{ width: `${Math.min(100, data.limit.percent)}%` }}
                    />
                  </div>
                  <p className="mt-1.5 text-sm font-semibold tabular-nums text-foreground">{data.limit.percent.toLocaleString('pt-BR')}% do limite</p>
                </div>
              )}

              <p className="mt-3 text-xs text-muted-foreground">
                {data.limit.source
                  ? <>Fonte informada: {data.limit.source}{data.limit.sourceDate ? `, consultada em ${fmtDate(data.limit.sourceDate)}` : ''}. </>
                  : null}
                <Link href="/dashboard/livro-caixa/empresa" className="underline">
                  {data.limit.level === 'unset' ? 'Informar limite anual' : 'Alterar limite ou fonte'}
                </Link>
              </p>
            </section>
          )}

          <div className="grid gap-4 xl:grid-cols-5">
            <section aria-labelledby="lc-evo-title" className="glass-card p-5 xl:col-span-3 min-w-0">
              <h2 id="lc-evo-title" className="text-base font-bold text-foreground">Receitas × despesas em {month.slice(0, 4)}</h2>
              <p className="text-xs text-muted-foreground mt-0.5">Por mês de referência, incluindo pendentes. A linha mostra o resultado de cada mês.</p>
              {data.evolution.every(e => e.revenues === '0.00' && e.expenses === '0.00') ? (
                <p className="py-16 text-center text-sm text-muted-foreground">Sem lançamentos neste ano.</p>
              ) : (
                <div className="mt-4 h-64" role="img" aria-label={`Gráfico de receitas e despesas por mês de ${month.slice(0, 4)}. Os valores também aparecem no relatório de resultado mensal.`}>
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={chartData} margin={{ top: 5, right: 5, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                      <XAxis dataKey="month" tickFormatter={monthShort} tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} />
                      <YAxis width={56} tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false}
                        tickFormatter={(v: number) => Math.abs(v) >= 1000 ? `${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil` : String(v)} />
                      <Tooltip content={<MoneyTooltip />} cursor={{ fill: 'hsl(var(--muted) / 0.5)' }} />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Bar dataKey="Receitas" fill={CHART.revenue} radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />
                      <Bar dataKey="Despesas" fill={CHART.expense} radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />
                      <Line type="monotone" dataKey="Resultado" stroke="var(--primary)" strokeWidth={2} dot={false} isAnimationActive={false} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              )}
              <Link href="/dashboard/livro-caixa/relatorios?tipo=resultado-mensal" className="mt-3 inline-block text-sm underline text-muted-foreground hover:text-foreground">
                Ver valores mês a mês
              </Link>
            </section>

            <section aria-labelledby="lc-cat-title" className="glass-card p-5 xl:col-span-2 min-w-0">
              <h2 id="lc-cat-title" className="text-base font-bold text-foreground">Despesas por categoria</h2>
              <p className="text-xs text-muted-foreground mt-0.5">{monthLong(month)}, por mês de referência</p>
              {data.expensesByCategory.length === 0 ? (
                <div className="py-10 flex flex-col items-center text-center">
                  <PieChart size={22} className="text-muted-foreground" aria-hidden="true" />
                  <p className="mt-2 text-sm text-muted-foreground">Nenhuma despesa neste mês.</p>
                </div>
              ) : (
                <ul className="mt-4 space-y-3">
                  {data.expensesByCategory.slice(0, 8).map(c => (
                    <li key={c.category}>
                      <div className="flex items-baseline justify-between gap-3 text-sm">
                        <span className="text-foreground truncate">{c.category}</span>
                        <span className="font-semibold tabular-nums text-foreground shrink-0">{fmtMoney(c.total)}</span>
                      </div>
                      <div className="mt-1 h-1.5 rounded-full bg-muted overflow-hidden" aria-hidden="true">
                        <div className="h-full rounded-full bg-[color:var(--primary)]" style={{ width: `${maxCat > 0 ? Math.max(2, (Number(c.total) / maxCat) * 100) : 0}%` }} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {data.expensesByCategory.length > 8 && (
                <Link href="/dashboard/livro-caixa/relatorios?tipo=despesas-por-categoria" className="mt-3 inline-block text-sm underline text-muted-foreground hover:text-foreground">
                  Ver todas as categorias
                </Link>
              )}
            </section>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <LegalNotice />
            <button type="button" onClick={() => load(month)} disabled={loading} className={cn('btn-ghost min-h-11 disabled:opacity-60', focusRing)}>
              <RefreshCw size={15} className={cn(loading && 'animate-spin motion-reduce:animate-none')} aria-hidden="true" /> Atualizar
            </button>
          </div>
        </div>
      ) : null}
    </LivroCaixaShell>
  )
}
