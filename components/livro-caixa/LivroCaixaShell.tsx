'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { MotionConfig } from 'framer-motion'
import { DashboardLayout } from '@/components/layout/DashboardLayout'
import { cn } from '@/lib/utils'
import { focusRing } from './ui'

const SECTIONS = [
  { href: '/dashboard/livro-caixa', label: 'Painel', exact: true },
  { href: '/dashboard/livro-caixa/movimentacoes', label: 'Movimentações' },
  { href: '/dashboard/livro-caixa/relatorios', label: 'Relatórios' },
  { href: '/dashboard/livro-caixa/categorias', label: 'Categorias' },
  { href: '/dashboard/livro-caixa/recorrencias', label: 'Recorrências' },
  { href: '/dashboard/livro-caixa/empresa', label: 'Empresa' },
  { href: '/dashboard/livro-caixa/backup', label: 'Backup' },
]

interface ShellProps {
  title: string
  description?: string
  actions?: React.ReactNode
  children: React.ReactNode
}

export function LivroCaixaShell({ title, description, actions, children }: ShellProps) {
  const pathname = usePathname() ?? ''
  const isCurrent = (s: (typeof SECTIONS)[number]) =>
    s.exact ? pathname === s.href : pathname === s.href || pathname.startsWith(`${s.href}/`)

  return (
    <DashboardLayout>
      <MotionConfig reducedMotion="user">
        <div className="space-y-6 min-w-0">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div className="min-w-0">
                <p className="text-sm font-medium text-muted-foreground">Livro Caixa</p>
                <h1 className="text-xl font-bold text-foreground">{title}</h1>
                {description && <p className="text-sm text-muted-foreground mt-0.5 max-w-2xl">{description}</p>}
              </div>
              {actions && <div className="flex gap-2 flex-wrap">{actions}</div>}
            </div>

            <nav aria-label="Seções do Livro Caixa" className="-mx-4 px-4 lg:mx-0 lg:px-0 overflow-x-auto">
              <ul className="flex gap-1 min-w-max border-b border-border">
                {SECTIONS.map(s => {
                  const current = isCurrent(s)
                  return (
                    <li key={s.href}>
                      <Link
                        href={s.href}
                        aria-current={current ? 'page' : undefined}
                        className={cn(
                          'relative inline-flex items-center min-h-11 px-3 text-sm font-medium rounded-t-lg transition-colors duration-150',
                          focusRing,
                          current ? 'text-foreground' : 'text-muted-foreground hover:text-foreground hover:bg-muted/60',
                        )}
                      >
                        {s.label}
                        {current && <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-[color:var(--primary)]" aria-hidden="true" />}
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </nav>
          </div>
          {children}
        </div>
      </MotionConfig>
    </DashboardLayout>
  )
}
