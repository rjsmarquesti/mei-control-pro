'use client'

import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { fmtDate, type Entry } from './api'
import { focusRing, SignedValue, StatusPill } from './ui'

const href = (id: string) => `/dashboard/livro-caixa/movimentacoes/${id}`

/** Tabela no desktop; lista de cartões no celular. Cada item abre o lançamento. */
export function EntryList({ items }: { items: Entry[] }) {
  return (
    <>
      <ul className="md:hidden divide-y divide-border" aria-label="Lançamentos">
        {items.map(e => (
          <li key={e.id}>
            <Link href={href(e.id)} className={cn('flex items-center gap-3 px-4 py-3 min-h-[64px] active:bg-muted/60 transition-colors', focusRing)}>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-foreground truncate">{e.description}</p>
                <p className="text-xs text-muted-foreground truncate">
                  {fmtDate(e.date)} · {e.category}{e.counterparty ? ` · ${e.counterparty}` : ''}
                </p>
                <div className="mt-1"><StatusPill status={e.status} type={e.type} /></div>
              </div>
              <SignedValue type={e.type} value={e.value} status={e.status} className="text-sm" />
              <ChevronRight size={16} className="text-muted-foreground shrink-0" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>

      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">Lançamentos do livro caixa</caption>
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted-foreground">
              <th scope="col" className="px-4 py-3 font-medium">Data</th>
              <th scope="col" className="px-4 py-3 font-medium">Descrição</th>
              <th scope="col" className="px-4 py-3 font-medium">Categoria</th>
              <th scope="col" className="px-4 py-3 font-medium">Pagamento</th>
              <th scope="col" className="px-4 py-3 font-medium">Situação</th>
              <th scope="col" className="px-4 py-3 font-medium text-right">Valor</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/70">
            {items.map(e => (
              <tr key={e.id} className="hover:bg-muted/40 transition-colors">
                <td className="px-4 py-3 whitespace-nowrap tabular-nums text-muted-foreground">{fmtDate(e.date)}</td>
                <td className="px-4 py-3 max-w-[22rem]">
                  <Link href={href(e.id)} className={cn('font-medium text-foreground hover:underline rounded', focusRing)}>
                    {e.description}
                  </Link>
                  {e.counterparty && <p className="text-xs text-muted-foreground truncate">{e.counterparty}</p>}
                </td>
                <td className="px-4 py-3 text-muted-foreground">{e.category}</td>
                <td className="px-4 py-3 text-muted-foreground">{e.paymentMethod ?? '—'}</td>
                <td className="px-4 py-3"><StatusPill status={e.status} type={e.type} /></td>
                <td className="px-4 py-3 text-right"><SignedValue type={e.type} value={e.value} status={e.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
