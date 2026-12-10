'use client'

export const dynamic = 'force-dynamic'

import { useRef, useState } from 'react'
import { Download, FileUp, Upload } from 'lucide-react'
import { LivroCaixaShell } from '@/components/livro-caixa/LivroCaixaShell'
import { ConfirmDialog } from '@/components/livro-caixa/ConfirmDialog'
import { focusRing, Notice, PlanUpsell, SignedValue, Spinner, tone } from '@/components/livro-caixa/ui'
import { downloadFile, fmtDate, isPlanRequired, lcRequest, statusLabel, type ApiError, type EntryStatus, type EntryType } from '@/components/livro-caixa/api'
import { Skeleton } from '@/components/ui/SkeletonCard'
import { usePlan } from '@/hooks/usePlan'
import { cn } from '@/lib/utils'

const MAX_BYTES = 5 * 1024 * 1024

interface Preview {
  toCreate: number
  duplicates: number
  invalid: { index: number; errors: string[] }[]
  invalidCount: number
  categoriesToCreate: number
  profile: 'will_apply' | 'kept_current' | 'absent' | 'invalid'
  sample: { date: string; type: EntryType; description: string; value: string; category: string; status: EntryStatus }[]
}

interface CommitResult { created: number; categoriesCreated: number; profileApplied: boolean; duplicates: number; invalidCount: number }

const PROFILE_TEXT: Record<Preview['profile'], string> = {
  will_apply: 'O perfil da empresa do arquivo será aplicado (o seu ainda está em branco).',
  kept_current: 'O perfil da empresa que você já preencheu será mantido; o do arquivo será ignorado.',
  absent: 'O arquivo não traz perfil da empresa.',
  invalid: 'O perfil da empresa do arquivo tem dados inválidos e será ignorado.',
}

export default function BackupPage() {
  const { hasAccess, loading: planLoading } = usePlan()
  const allowed = hasAccess('pro')
  const fileRef = useRef<HTMLInputElement>(null)
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState<ApiError | null>(null)
  const [exported, setExported] = useState(false)
  const [fileName, setFileName] = useState('')
  const [backup, setBackup] = useState<unknown>(null)
  const [fileError, setFileError] = useState('')
  const [previewing, setPreviewing] = useState(false)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [previewError, setPreviewError] = useState<ApiError | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [committing, setCommitting] = useState(false)
  const [commitError, setCommitError] = useState<ApiError | null>(null)
  const [result, setResult] = useState<CommitResult | null>(null)
  const [planDenied, setPlanDenied] = useState(false)

  async function doExport() {
    if (exporting) return
    setExporting(true)
    setExportError(null)
    setExported(false)
    const { error } = await downloadFile('/api/livro-caixa/backup/export', 'livro-caixa-backup.json')
    setExporting(false)
    if (error) { if (isPlanRequired(error)) setPlanDenied(true); setExportError(error) } else setExported(true)
  }

  function reset() {
    setBackup(null)
    setPreview(null)
    setPreviewError(null)
    setCommitError(null)
    setFileError('')
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    reset()
    setResult(null)
    if (!file) { setFileName(''); return }
    setFileName(file.name)
    if (file.size > MAX_BYTES) { setFileError('Arquivo grande demais (máximo 5 MB).'); return }
    let parsed: unknown
    try {
      parsed = JSON.parse(await file.text())
    } catch {
      setFileError('Este arquivo não é um backup válido. Use o arquivo .json baixado nesta tela.')
      return
    }
    setBackup(parsed)
    setPreviewing(true)
    const r = await lcRequest<Preview>('/api/livro-caixa/backup/import/preview', { method: 'POST', json: { backup: parsed } })
    setPreviewing(false)
    if (r.ok) setPreview(r.data)
    else { if (isPlanRequired(r.error)) setPlanDenied(true); setPreviewError(r.error) }
  }

  async function commit() {
    if (!backup || committing) return
    setCommitting(true)
    setCommitError(null)
    const r = await lcRequest<CommitResult>('/api/livro-caixa/backup/import/commit', { method: 'POST', json: { backup, confirm: true } })
    setCommitting(false)
    setConfirmOpen(false)
    if (!r.ok) { setCommitError(r.error); return }
    setResult(r.data)
    reset()
    setFileName('')
    if (fileRef.current) fileRef.current.value = ''
  }

  const hasSomething = !!preview && (preview.toCreate > 0 || preview.categoriesToCreate > 0 || preview.profile === 'will_apply')

  return (
    <LivroCaixaShell title="Backup" description="Guarde uma cópia do seu livro caixa ou restaure a partir de um backup. Importar nunca duplica o que você já tem.">
      {planLoading ? (
        <Skeleton className="h-40 w-full rounded-2xl" />
      ) : !allowed || planDenied ? (
        <PlanUpsell feature="Backup e importação" message="Com o plano Pro você baixa uma cópia completa do livro caixa e pode restaurá-la quando precisar." />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
          <section aria-labelledby="bk-export-title" className="glass-card p-5 sm:p-6 space-y-3">
            <h2 id="bk-export-title" className="text-base font-bold text-foreground">Baixar backup</h2>
            <p className="text-sm text-muted-foreground">
              Um arquivo .json com todos os lançamentos, categorias e o perfil da empresa. Guarde em um lugar seguro: ele tem seus dados financeiros.
            </p>
            <button type="button" onClick={doExport} disabled={exporting} aria-busy={exporting || undefined} className={cn('btn-primary min-h-11 disabled:opacity-60 disabled:cursor-not-allowed', focusRing)}>
              {exporting ? <Spinner /> : <Download size={16} aria-hidden="true" />}
              {exporting ? 'Gerando…' : 'Baixar backup'}
            </button>
            {exported && <Notice kind="success">Backup baixado.</Notice>}
            {exportError && <Notice kind="error">{exportError.message}</Notice>}
          </section>

          <section aria-labelledby="bk-import-title" className="glass-card p-5 sm:p-6 space-y-4">
            <h2 id="bk-import-title" className="text-base font-bold text-foreground">Importar backup</h2>
            <p className="text-sm text-muted-foreground">
              Escolha um arquivo de backup. Primeiro mostramos o que vai entrar; nada é gravado até você confirmar.
            </p>
            <div>
              <label htmlFor="bk-file" className="block text-sm font-medium text-foreground mb-1.5">Arquivo de backup (.json)</label>
              <label
                className={cn(
                  'flex items-center gap-3 min-h-11 px-3 py-2.5 rounded-xl border border-dashed border-border cursor-pointer hover:bg-muted/50 transition-colors duration-150',
                  'has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[color:var(--primary)]',
                )}
              >
                <FileUp size={18} className="text-muted-foreground shrink-0" aria-hidden="true" />
                <span className="text-sm text-foreground truncate">{fileName || 'Escolher arquivo'}</span>
                <input
                  ref={fileRef}
                  id="bk-file"
                  type="file"
                  accept=".json,application/json"
                  onChange={onFile}
                  disabled={previewing || committing}
                  className="sr-only"
                />
              </label>
            </div>

            {previewing && <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status"><Spinner /> Conferindo o arquivo…</p>}
            {fileError && <Notice kind="error">{fileError}</Notice>}
            {previewError && <Notice kind="error">{previewError.message}</Notice>}
            {result && (
              <Notice kind="success">
                Importação concluída: {result.created} {result.created === 1 ? 'lançamento novo' : 'lançamentos novos'}
                {result.categoriesCreated > 0 && `, ${result.categoriesCreated} ${result.categoriesCreated === 1 ? 'categoria' : 'categorias'}`}
                {result.profileApplied && ', perfil da empresa aplicado'}.
                {result.duplicates > 0 && ` ${result.duplicates} já existiam e foram ignorados.`}
              </Notice>
            )}

            {preview && (
              <div className="space-y-4" aria-live="polite">
                <h3 className="text-sm font-bold text-foreground">Prévia da importação</h3>
                <dl className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl bg-muted p-3">
                    <dt className="text-xs text-muted-foreground">Lançamentos novos</dt>
                    <dd className={cn('text-lg font-bold tabular-nums', tone.revenue)}>{preview.toCreate}</dd>
                  </div>
                  <div className="rounded-xl bg-muted p-3">
                    <dt className="text-xs text-muted-foreground">Já existentes (ignorados)</dt>
                    <dd className="text-lg font-bold tabular-nums text-foreground">{preview.duplicates}</dd>
                  </div>
                  <div className="rounded-xl bg-muted p-3">
                    <dt className="text-xs text-muted-foreground">Linhas com erro (ignoradas)</dt>
                    <dd className={cn('text-lg font-bold tabular-nums', preview.invalidCount > 0 ? tone.expense : 'text-foreground')}>{preview.invalidCount}</dd>
                  </div>
                  <div className="rounded-xl bg-muted p-3">
                    <dt className="text-xs text-muted-foreground">Categorias novas</dt>
                    <dd className="text-lg font-bold tabular-nums text-foreground">{preview.categoriesToCreate}</dd>
                  </div>
                </dl>
                <p className="text-sm text-muted-foreground">{PROFILE_TEXT[preview.profile]}</p>

                {preview.invalid.length > 0 && (
                  <div>
                    <p className="text-sm font-medium text-foreground mb-1.5">
                      Linhas com erro{preview.invalidCount > preview.invalid.length ? ` (mostrando ${preview.invalid.length} de ${preview.invalidCount})` : ''}
                    </p>
                    <ul className="max-h-48 overflow-y-auto rounded-xl border border-border divide-y divide-border/70 text-xs">
                      {preview.invalid.map(i => (
                        <li key={i.index} className="px-3 py-2">
                          <span className="font-semibold text-foreground">Linha {i.index + 1}:</span>{' '}
                          <span className="text-muted-foreground">{i.errors.join('; ')}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {preview.sample.length > 0 && (
                  <div>
                    <p className="text-sm font-medium text-foreground mb-1.5">Exemplos do que vai entrar</p>
                    <ul className="rounded-xl border border-border divide-y divide-border/70">
                      {preview.sample.map((s, i) => (
                        <li key={i} className="px-3 py-2 flex items-center gap-3 text-sm">
                          <div className="min-w-0 flex-1">
                            <p className="text-foreground truncate">{s.description}</p>
                            <p className="text-xs text-muted-foreground">{fmtDate(s.date)}, {s.category}, {statusLabel(s.status, s.type).toLowerCase()}</p>
                          </div>
                          <SignedValue type={s.type} value={s.value} status={s.status} className="text-sm" />
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {commitError && <Notice kind="error">{commitError.message}</Notice>}

                {hasSomething ? (
                  <div className="flex flex-wrap gap-2 justify-end">
                    <button type="button" onClick={() => { reset(); setFileName(''); if (fileRef.current) fileRef.current.value = '' }} className={cn('btn-ghost min-h-11', focusRing)}>
                      Escolher outro arquivo
                    </button>
                    <button type="button" onClick={() => setConfirmOpen(true)} className={cn('btn-primary min-h-11', focusRing)}>
                      <Upload size={16} aria-hidden="true" /> Confirmar importação
                    </button>
                  </div>
                ) : (
                  <Notice kind="info">Nada novo para importar: tudo neste arquivo já está no seu livro caixa.</Notice>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title="Importar este backup?"
        confirmLabel="Importar agora"
        busyLabel="Importando…"
        busy={committing}
        onConfirm={commit}
        onClose={() => setConfirmOpen(false)}
      >
        {preview && (
          <p>
            Serão adicionados {preview.toCreate} {preview.toCreate === 1 ? 'lançamento' : 'lançamentos'}
            {preview.categoriesToCreate > 0 && ` e ${preview.categoriesToCreate} ${preview.categoriesToCreate === 1 ? 'categoria' : 'categorias'}`}.
            {preview.profile === 'will_apply' && ' O perfil da empresa, hoje em branco, será preenchido com o do arquivo.'}
            {' '}Nenhum lançamento ou categoria que você já tem será apagado ou alterado.
          </p>
        )}
      </ConfirmDialog>
    </LivroCaixaShell>
  )
}
