'use client'

export const dynamic = 'force-dynamic'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, Download, FileSpreadsheet, FileText, Lock, SearchX } from 'lucide-react'
import { LivroCaixaShell } from '@/components/livro-caixa/LivroCaixaShell'
import { EmptyState, focusRing, inputCls, LegalNotice, Notice, SignedValue, Spinner, tone } from '@/components/livro-caixa/ui'
import { downloadFile, fmtDate, fmtMoney, isPlanRequired, lcRequest, monthLong, type ApiError, type EntryType } from '@/components/livro-caixa/api'
import { Skeleton } from '@/components/ui/SkeletonCard'
import { usePlan } from '@/hooks/usePlan'
import { todaySP } from '@/lib/livro-caixa/dates'
import { cn } from '@/lib/utils'

type Kind = 'livro' | 'receitas' | 'despesas-por-categoria' | 'resultado-mensal' | 'pendentes'
type Mode = 'month' | 'year' | 'range'

const KINDS: { id: Kind; label: string; help: string }[] = [
  { id: 'livro', label: 'Livro caixa', help: 'Entradas e saídas pagas no período, com o saldo depois de cada lançamento.' },
  { id: 'receitas', label: 'Receitas', help: 'Tudo o que foi recebido no período.' },
  { id: 'despesas-por-categoria', label: 'Despesas por categoria', help: 'Despesas pelo mês de referência, incluindo as pendentes.' },
  { id: 'resultado-mensal', label: 'Resultado mensal', help: 'Receitas menos despesas em cada mês do ano, pelo mês de referência (inclui pendentes).' },
  { id: 'pendentes', label: 'Contas pendentes', help: 'Tudo o que ainda falta pagar ou receber, de qualquer data.' },
]

interface LivroData {
  summary: { previousBalance: string; revenues: string; expenses: string; netCash: string; finalBalance: string }
  rows: { id: string; date: string; type: EntryType; description: string; category: string; value: string; paymentMethod: string | null; counterparty: string | null; documentNumber: string | null; balanceAfter: string }[]
}
interface ReceitasData { rows: { id: string; date: string; description: string; category: string; value: string; paymentMethod: string | null; counterparty: string | null }[]; total: string }
interface CategoriasData { items: { category: string; total: string; percent: number }[]; total: string }
interface MensalData { months: { month: string; revenues: string; expenses: string; result: string }[]; totals: { revenues: string; expenses: string; result: string } }
interface PendentesData {
  rows: { id: string; date: string; type: EntryType; description: string; category: string; value: string; counterparty: string | null; overdue: boolean }[]
  totals: { revenues: string; expenses: string; overdueRevenues: string; overdueExpenses: string }
}
type ReportData = (LivroData | ReceitasData | CategoriasData | MensalData | PendentesData) & { truncated?: boolean }

const th = 'px-4 py-3 font-medium text-left text-xs text-muted-foreground'
const td = 'px-4 py-3'

function Summary({ items }: { items: { label: string; value: string; toneKey?: 'revenue' | 'expense' | 'pending' }[] }) {
  return (
    <dl className="grid grid-cols-1 min-[420px]:grid-cols-2 lg:grid-cols-5 gap-3">
      {items.map(i => (
        <div key={i.label} className="glass-card p-4 min-w-0">
          <dt className="text-xs text-muted-foreground">{i.label}</dt>
          <dd className={cn('mt-1 text-lg font-bold tabular-nums truncate', i.toneKey ? tone[i.toneKey] : 'text-foreground')}>{i.value}</dd>
        </div>
      ))}
    </dl>
  )
}

const ResultValue = ({ v }: { v: string }) => (
  <span className={cn('font-semibold tabular-nums', v.startsWith('-') ? tone.expense : 'text-foreground')}>{fmtMoney(v)}</span>
)

export default function RelatoriosLivroPage() {
  const { hasAccess, loading: planLoading } = usePlan()
  const canExport = hasAccess('pro')
  const [kind, setKind] = useState<Kind>('livro')
  const [mode, setMode] = useState<Mode>('month')
  const [month, setMonth] = useState('')
  const [year, setYear] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [data, setData] = useState<ReportData | null>(null)
  const [dataKind, setDataKind] = useState<Kind | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const [exporting, setExporting] = useState<string | null>(null)
  const [exportError, setExportError] = useState<ApiError | null>(null)

  useEffect(() => {
    const today = todaySP()
    setMonth(today.slice(0, 7))
    setYear(today.slice(0, 4))
    setFrom(`${today.slice(0, 7)}-01`)
    setTo(today)
    const tipo = new URLSearchParams(window.location.search).get('tipo')
    if (tipo && KINDS.some(k => k.id === tipo)) setKind(tipo as Kind)
  }, [])

  const effMode: Mode = kind === 'resultado-mensal' ? 'year' : mode

  const periodQuery = useCallback((): string | null => {
    if (effMode === 'month') return /^\d{4}-\d{2}$/.test(month) ? `month=${month}` : null
    if (effMode === 'year') return /^\d{4}$/.test(year) ? `year=${year}` : null
    return from && to ? `from=${from}&to=${to}` : null
  }, [effMode, month, year, from, to])

  useEffect(() => {
    if (!month) return // ainda inicializando
    const pq = kind === 'pendentes' ? '' : periodQuery()
    if (pq === null) return
    let alive = true
    setLoading(true)
    lcRequest<ReportData>(`/api/livro-caixa/reports/${kind}${pq ? `?${pq}` : ''}`).then(r => {
      if (!alive) return
      if (r.ok) { setData(r.data); setDataKind(kind); setError(null) } else setError(r.error)
      setLoading(false)
    })
    return () => { alive = false }
  }, [kind, periodQuery, month])

  async function exportAs(format: 'pdf' | 'csv' | 'xlsx') {
    const pq = periodQuery()
    if (!pq || exporting) return
    setExporting(format)
    setExportError(null)
    const { error: err } = await downloadFile(`/api/livro-caixa/export/${format}?${pq}`, `livro-caixa.${format}`)
    setExporting(null)
    if (err) setExportError(err)
  }

  const current = KINDS.find(k => k.id === kind)!
  const periodLabel = effMode === 'month' ? monthLong(month) : effMode === 'year' ? year : `${fmtDate(from)} a ${fmtDate(to)}`
  const shown = dataKind === kind ? data : null

  return (
    <LivroCaixaShell title="Relatórios" description="Veja os números na tela em qualquer plano. Baixar em PDF, CSV ou planilha é do plano Pro.">
      <div className="glass-card p-4 sm:p-5 space-y-4">
        <div className="-mx-1 overflow-x-auto">
          <div className="flex gap-1.5 px-1 min-w-max" role="group" aria-label="Tipo de relatório">
            {KINDS.map(k => (
              <button
                key={k.id}
                type="button"
                aria-pressed={kind === k.id}
                onClick={() => setKind(k.id)}
                className={cn(
                  'min-h-11 px-3.5 rounded-xl text-sm font-medium border transition-colors duration-150',
                  focusRing,
                  kind === k.id ? 'border-transparent bg-[color:var(--primary)] text-white' : 'border-border text-muted-foreground hover:text-foreground hover:bg-muted/60',
                )}
              >
                {k.label}
              </button>
            ))}
          </div>
        </div>
        <p className="text-sm text-muted-foreground">{current.help}</p>

        {kind !== 'pendentes' && (
          <div className="flex flex-wrap items-end gap-3">
            {kind !== 'resultado-mensal' && (
              <div>
                <label htmlFor="rel-mode" className="block text-sm font-medium text-foreground mb-1.5">Período</label>
                <select id="rel-mode" value={mode} onChange={e => setMode(e.target.value as Mode)} className={cn(inputCls, 'w-44')}>
                  <option value="month">Um mês</option>
                  <option value="year">Um ano</option>
                  <option value="range">Entre datas</option>
                </select>
              </div>
            )}
            {effMode === 'month' && (
              <div>
                <label htmlFor="rel-month" className="block text-sm font-medium text-foreground mb-1.5">Mês</label>
                <input id="rel-month" type="month" value={month} onChange={e => e.target.value && setMonth(e.target.value)} className={cn(inputCls, 'w-48')} />
              </div>
            )}
            {effMode === 'year' && (
              <div>
                <label htmlFor="rel-year" className="block text-sm font-medium text-foreground mb-1.5">Ano</label>
                <input id="rel-year" type="number" inputMode="numeric" min={2000} max={2100} value={year} onChange={e => setYear(e.target.value)} className={cn(inputCls, 'w-32 tabular-nums')} />
              </div>
            )}
            {effMode === 'range' && (
              <>
                <div>
                  <label htmlFor="rel-from" className="block text-sm font-medium text-foreground mb-1.5">De</label>
                  <input id="rel-from" type="date" value={from} onChange={e => setFrom(e.target.value)} className={cn(inputCls, 'w-44')} />
                </div>
                <div>
                  <label htmlFor="rel-to" className="block text-sm font-medium text-foreground mb-1.5">Até</label>
                  <input id="rel-to" type="date" value={to} onChange={e => setTo(e.target.value)} className={cn(inputCls, 'w-44')} />
                </div>
              </>
            )}
          </div>
        )}

        {kind !== 'pendentes' && (
          <div className="pt-3 border-t border-border space-y-3">
            <p className="text-sm font-medium text-foreground">Baixar o livro caixa de {periodLabel}</p>
            {planLoading ? (
              <Skeleton className="h-11 w-72" />
            ) : canExport ? (
              <div className="flex flex-wrap gap-2">
                {([
                  { f: 'pdf', label: 'PDF', Icon: FileText },
                  { f: 'xlsx', label: 'Planilha (XLSX)', Icon: FileSpreadsheet },
                  { f: 'csv', label: 'CSV', Icon: Download },
                ] as const).map(({ f, label, Icon }) => (
                  <button
                    key={f}
                    type="button"
                    disabled={!!exporting}
                    aria-busy={exporting === f || undefined}
                    onClick={() => exportAs(f)}
                    className={cn('btn-outline min-h-11 disabled:opacity-60 disabled:cursor-not-allowed', focusRing)}
                  >
                    {exporting === f ? <Spinner /> : <Icon size={16} aria-hidden="true" />}
                    {exporting === f ? 'Gerando…' : label}
                  </button>
                ))}
              </div>
            ) : (
              <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                <Lock size={15} aria-hidden="true" /> Exportar em PDF, CSV e planilha está disponível no plano Pro.
                <Link href="/dashboard/assinatura" className={cn('underline font-semibold text-foreground rounded', focusRing)}>Ver planos</Link>
              </p>
            )}
            {exportError && (
              isPlanRequired(exportError)
                ? <Notice kind="info">Exportar está disponível a partir do plano Pro. <Link href="/dashboard/assinatura" className="underline font-semibold">Ver planos</Link></Notice>
                : <Notice kind="error">{exportError.message}</Notice>
            )}
          </div>
        )}
      </div>

      {error && <Notice kind="error">{error.message}</Notice>}
      {shown?.truncated && <Notice kind="warning">O período tem lançamentos demais; o relatório pode estar incompleto. Escolha um período menor.</Notice>}

      {!shown && loading ? (
        <div className="space-y-3" aria-busy="true" aria-label="Carregando relatório">
          <Skeleton className="h-24 w-full rounded-2xl" />
          <Skeleton className="h-64 w-full rounded-2xl" />
        </div>
      ) : shown ? (
        <div className={cn('space-y-4 transition-opacity duration-150', loading && 'opacity-60')} aria-busy={loading || undefined}>
          {kind === 'livro' && <LivroView d={shown as LivroData} />}
          {kind === 'receitas' && <ReceitasView d={shown as ReceitasData} />}
          {kind === 'despesas-por-categoria' && <CategoriasView d={shown as CategoriasData} />}
          {kind === 'resultado-mensal' && <MensalView d={shown as MensalData} />}
          {kind === 'pendentes' && <PendentesView d={shown as PendentesData} />}
        </div>
      ) : null}

      <LegalNotice />
    </LivroCaixaShell>
  )
}

function Empty({ text }: { text: string }) {
  return <div className="glass-card"><EmptyState icon={SearchX} title="Nada neste período" text={text} /></div>
}

function LivroView({ d }: { d: LivroData }) {
  return (
    <>
      <Summary items={[
        { label: 'Saldo anterior', value: fmtMoney(d.summary.previousBalance) },
        { label: 'Entradas', value: fmtMoney(d.summary.revenues), toneKey: 'revenue' },
        { label: 'Saídas', value: fmtMoney(d.summary.expenses), toneKey: 'expense' },
        { label: 'Resultado do caixa', value: fmtMoney(d.summary.netCash) },
        { label: 'Saldo final', value: fmtMoney(d.summary.finalBalance) },
      ]} />
      {d.rows.length === 0 ? <Empty text="Nenhuma entrada ou saída paga neste período." /> : (
        <div className="glass-card">
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[40rem]">
              <caption className="sr-only">Livro caixa do período</caption>
              <thead><tr className="border-b border-border">
                <th scope="col" className={th}>Data</th>
                <th scope="col" className={th}>Descrição</th>
                <th scope="col" className={th}>Categoria</th>
                <th scope="col" className={cn(th, 'text-right')}>Valor</th>
                <th scope="col" className={cn(th, 'text-right')}>Saldo</th>
              </tr></thead>
              <tbody className="divide-y divide-border/70">
                {d.rows.map(r => (
                  <tr key={r.id}>
                    <td className={cn(td, 'whitespace-nowrap tabular-nums text-muted-foreground')}>{fmtDate(r.date)}</td>
                    <td className={td}>
                      <Link href={`/dashboard/livro-caixa/movimentacoes/${r.id}`} className={cn('text-foreground hover:underline rounded', focusRing)}>{r.description}</Link>
                      {r.counterparty && <p className="text-xs text-muted-foreground">{r.counterparty}</p>}
                    </td>
                    <td className={cn(td, 'text-muted-foreground')}>{r.category}</td>
                    <td className={cn(td, 'text-right')}><SignedValue type={r.type} value={r.value} /></td>
                    <td className={cn(td, 'text-right')}><ResultValue v={r.balanceAfter} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  )
}

function ReceitasView({ d }: { d: ReceitasData }) {
  if (d.rows.length === 0) return <Empty text="Nenhuma receita recebida neste período." />
  return (
    <div className="glass-card">
      <div className="overflow-x-auto">
        <table className="w-full text-sm min-w-[36rem]">
          <caption className="sr-only">Receitas recebidas no período</caption>
          <thead><tr className="border-b border-border">
            <th scope="col" className={th}>Data</th>
            <th scope="col" className={th}>Descrição</th>
            <th scope="col" className={th}>Categoria</th>
            <th scope="col" className={th}>Pagamento</th>
            <th scope="col" className={cn(th, 'text-right')}>Valor</th>
          </tr></thead>
          <tbody className="divide-y divide-border/70">
            {d.rows.map(r => (
              <tr key={r.id}>
                <td className={cn(td, 'whitespace-nowrap tabular-nums text-muted-foreground')}>{fmtDate(r.date)}</td>
                <td className={td}>
                  <span className="text-foreground">{r.description}</span>
                  {r.counterparty && <p className="text-xs text-muted-foreground">{r.counterparty}</p>}
                </td>
                <td className={cn(td, 'text-muted-foreground')}>{r.category}</td>
                <td className={cn(td, 'text-muted-foreground')}>{r.paymentMethod ?? '—'}</td>
                <td className={cn(td, 'text-right')}><SignedValue type="revenue" value={r.value} /></td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr className="border-t border-border">
            <th scope="row" colSpan={4} className={cn(td, 'text-left font-semibold text-foreground')}>Total recebido</th>
            <td className={cn(td, 'text-right font-bold tabular-nums', tone.revenue)}>{fmtMoney(d.total)}</td>
          </tr></tfoot>
        </table>
      </div>
    </div>
  )
}

function CategoriasView({ d }: { d: CategoriasData }) {
  if (d.items.length === 0) return <Empty text="Nenhuma despesa neste período." />
  return (
    <div className="glass-card">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">Despesas por categoria</caption>
          <thead><tr className="border-b border-border">
            <th scope="col" className={th}>Categoria</th>
            <th scope="col" className={cn(th, 'text-right')}>Total</th>
            <th scope="col" className={cn(th, 'text-right w-28')}>% do total</th>
          </tr></thead>
          <tbody className="divide-y divide-border/70">
            {d.items.map(i => (
              <tr key={i.category}>
                <td className={cn(td, 'text-foreground')}>
                  {i.category}
                  <div className="mt-1.5 h-1.5 rounded-full bg-muted overflow-hidden" aria-hidden="true">
                    <div className="h-full rounded-full bg-[color:var(--primary)]" style={{ width: `${Math.max(1, i.percent)}%` }} />
                  </div>
                </td>
                <td className={cn(td, 'text-right font-semibold tabular-nums text-foreground')}>{fmtMoney(i.total)}</td>
                <td className={cn(td, 'text-right tabular-nums text-muted-foreground')}>{i.percent.toLocaleString('pt-BR')}%</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr className="border-t border-border">
            <th scope="row" className={cn(td, 'text-left font-semibold text-foreground')}>Total</th>
            <td className={cn(td, 'text-right font-bold tabular-nums', tone.expense)}>{fmtMoney(d.total)}</td>
            <td />
          </tr></tfoot>
        </table>
      </div>
    </div>
  )
}

function MensalView({ d }: { d: MensalData }) {
  return (
    <div className="glass-card">
      <div className="overflow-x-auto">
        <table className="w-full text-sm min-w-[30rem]">
          <caption className="sr-only">Resultado mês a mês</caption>
          <thead><tr className="border-b border-border">
            <th scope="col" className={th}>Mês</th>
            <th scope="col" className={cn(th, 'text-right')}>Receitas</th>
            <th scope="col" className={cn(th, 'text-right')}>Despesas</th>
            <th scope="col" className={cn(th, 'text-right')}>Resultado</th>
          </tr></thead>
          <tbody className="divide-y divide-border/70">
            {d.months.map(m => (
              <tr key={m.month}>
                <th scope="row" className={cn(td, 'text-left font-normal text-foreground capitalize')}>{monthLong(m.month).replace(/ de \d{4}$/, '')}</th>
                <td className={cn(td, 'text-right tabular-nums', tone.revenue)}>{fmtMoney(m.revenues)}</td>
                <td className={cn(td, 'text-right tabular-nums', tone.expense)}>{fmtMoney(m.expenses)}</td>
                <td className={cn(td, 'text-right')}><ResultValue v={m.result} /></td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr className="border-t border-border">
            <th scope="row" className={cn(td, 'text-left font-semibold text-foreground')}>Ano</th>
            <td className={cn(td, 'text-right font-bold tabular-nums', tone.revenue)}>{fmtMoney(d.totals.revenues)}</td>
            <td className={cn(td, 'text-right font-bold tabular-nums', tone.expense)}>{fmtMoney(d.totals.expenses)}</td>
            <td className={cn(td, 'text-right font-bold')}><ResultValue v={d.totals.result} /></td>
          </tr></tfoot>
        </table>
      </div>
    </div>
  )
}

function PendentesView({ d }: { d: PendentesData }) {
  return (
    <>
      <Summary items={[
        { label: 'A receber', value: fmtMoney(d.totals.revenues), toneKey: 'revenue' },
        { label: 'A pagar', value: fmtMoney(d.totals.expenses), toneKey: 'expense' },
        { label: 'A receber em atraso', value: fmtMoney(d.totals.overdueRevenues), toneKey: 'pending' },
        { label: 'A pagar em atraso', value: fmtMoney(d.totals.overdueExpenses), toneKey: 'pending' },
      ]} />
      {d.rows.length === 0 ? (
        <div className="glass-card"><EmptyState icon={SearchX} title="Nenhuma conta pendente" text="Tudo o que foi lançado já está pago ou recebido." /></div>
      ) : (
        <div className="glass-card">
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[36rem]">
              <caption className="sr-only">Contas pendentes</caption>
              <thead><tr className="border-b border-border">
                <th scope="col" className={th}>Vencimento</th>
                <th scope="col" className={th}>Descrição</th>
                <th scope="col" className={th}>Categoria</th>
                <th scope="col" className={cn(th, 'text-right')}>Valor</th>
              </tr></thead>
              <tbody className="divide-y divide-border/70">
                {d.rows.map(r => (
                  <tr key={r.id}>
                    <td className={cn(td, 'whitespace-nowrap tabular-nums')}>
                      <span className="text-muted-foreground">{fmtDate(r.date)}</span>
                      {r.overdue && (
                        <span className={cn('mt-0.5 flex items-center gap-1 text-xs font-semibold', tone.pending)}>
                          <AlertTriangle size={12} aria-hidden="true" /> Em atraso
                        </span>
                      )}
                    </td>
                    <td className={td}>
                      <Link href={`/dashboard/livro-caixa/movimentacoes/${r.id}`} className={cn('text-foreground hover:underline rounded', focusRing)}>{r.description}</Link>
                      {r.counterparty && <p className="text-xs text-muted-foreground">{r.counterparty}</p>}
                    </td>
                    <td className={cn(td, 'text-muted-foreground')}>{r.category}</td>
                    <td className={cn(td, 'text-right')}><SignedValue type={r.type} value={r.value} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  )
}
