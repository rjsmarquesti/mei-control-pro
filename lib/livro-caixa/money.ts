import { Prisma } from '@prisma/client'

const Decimal = Prisma.Decimal
export type Money = Prisma.Decimal
export type MoneyInput = Prisma.Decimal | string | number

/** Teto de Decimal(10,2) da coluna transactions.value. */
export const MAX_MONEY = '99999999.99'

const THOUSANDS = /^\d{1,3}(\.\d{3})+$/

function normalizeString(raw: string): string {
  let t = raw.trim().replace(/^R\$\s*/i, '').replace(/\s+/g, '')
  if (!t || /[^\d.,-]/.test(t)) throw new Error('Valor inválido')
  const commas = (t.match(/,/g) ?? []).length
  if (commas > 1) throw new Error('Valor inválido')
  if (commas === 1) {
    const [intPart, decPart] = t.split(',')
    const intDigits = intPart.replace(/^-/, '')
    if (!(/^\d+$/.test(intDigits) || THOUSANDS.test(intDigits)) || !/^\d+$/.test(decPart)) throw new Error('Valor inválido')
    t = `${intPart.replace(/\./g, '')}.${decPart}`
  } else if (THOUSANDS.test(t.replace(/^-/, ''))) {
    t = t.replace(/\./g, '') // "1.234" = mil duzentos e trinta e quatro
  }
  if (!/^-?\d+(\.\d+)?$/.test(t)) throw new Error('Valor inválido')
  return t
}

function toDecimal(input: unknown): Prisma.Decimal {
  let d: Prisma.Decimal
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) throw new Error('Valor inválido')
    d = new Decimal(input)
  } else if (typeof input === 'string') {
    d = new Decimal(normalizeString(input))
  } else if (input instanceof Decimal) {
    d = input
  } else {
    throw new Error('Valor inválido')
  }
  if (d.decimalPlaces() > 2) throw new Error('Use no máximo 2 casas decimais')
  if (d.abs().gt(MAX_MONEY)) throw new Error('Valor acima do limite permitido')
  return d.toDecimalPlaces(2)
}

/**
 * Converte entrada do usuário em Decimal positivo com no máximo 2 casas.
 * Nunca passa por float: strings vão direto ao Decimal.
 */
export function parseMoney(input: unknown): Money {
  const d = toDecimal(input)
  if (d.lte(0)) throw new Error('O valor deve ser maior que zero')
  return d
}

/** Como parseMoney, mas aceita zero e negativo (ex.: saldo inicial). */
export function parseSignedMoney(input: unknown): Money {
  return toDecimal(input)
}

/** Soma exata (aceita zero e negativos: é para totais, não para entrada de usuário). */
export function sumMoney(values: MoneyInput[]): Money {
  return values.reduce<Money>((acc, v) => acc.plus(new Decimal(v)), new Decimal(0))
}

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

/** Somente para exibição. Contas nunca usam o resultado. */
export function formatBRL(value: MoneyInput): string {
  return BRL.format(Number(new Decimal(value).toFixed(2)))
}
