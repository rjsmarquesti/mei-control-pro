/**
 * Datas do livro caixa são "data pura" (coluna @db.Date): sempre meia-noite UTC.
 * "Hoje" é calculado em America/Sao_Paulo, nunca no fuso do servidor.
 */

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

export function todaySP(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

export function parseDateOnly(value: string): Date {
  const m = typeof value === 'string' ? ISO_DATE.exec(value) : null
  if (!m) throw new Error('Data inválida (use AAAA-MM-DD)')
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const date = new Date(Date.UTC(y, mo - 1, d))
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) {
    throw new Error('Data inexistente')
  }
  return date
}

export function toISODate(date: Date): string {
  return date.toISOString().slice(0, 10)
}

/** DD/MM/AAAA sem deslocar o dia por fuso (AP-020). */
export function formatDateBR(value: Date | string): string {
  const date = typeof value === 'string' ? parseDateOnly(value.slice(0, 10)) : value
  const dd = String(date.getUTCDate()).padStart(2, '0')
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0')
  return `${dd}/${mm}/${date.getUTCFullYear()}`
}

export function competenceOf(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1))
}

export function monthRange(year: number, month: number): { from: Date; to: Date } {
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    throw new Error('Mês inválido')
  }
  return { from: new Date(Date.UTC(year, month - 1, 1)), to: new Date(Date.UTC(year, month, 0)) }
}
