import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'

export const DEFAULT_REVENUE_CATEGORIES = ['Venda de produtos', 'Prestação de serviços', 'Outras receitas']

export const DEFAULT_EXPENSE_CATEGORIES = [
  'Compra de mercadorias',
  'Materiais',
  'Aluguel',
  'Energia',
  'Água',
  'Internet e telefone',
  'Transporte',
  'Marketing',
  'Taxas bancárias',
  'Impostos e DAS',
  'Serviços de terceiros',
  'Equipamentos',
  'Outras despesas',
]

/**
 * Primeira abertura do livro: cria o perfil da empresa e as categorias iniciais.
 * O perfil serve de marcador ("já inicializado"), então categorias que o usuário
 * apagou depois não voltam. Categorias já existentes nunca são tocadas.
 */
export async function ensureLivroCaixaSetup(userId: string) {
  const existing = await prisma.businessProfile.findUnique({ where: { userId } })
  if (existing) return existing
  try {
    return await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const profile = await tx.businessProfile.create({ data: { userId } })
      const have = await tx.category.findMany({ where: { userId }, select: { name: true, type: true } })
      const key = (n: string, t: string) => `${t}:${n.trim().toLowerCase()}`
      const taken = new Set(have.map(c => key(c.name, c.type)))
      const wanted = [
        ...DEFAULT_REVENUE_CATEGORIES.map(name => ({ name, type: 'revenue' })),
        ...DEFAULT_EXPENSE_CATEGORIES.map(name => ({ name, type: 'expense' })),
      ].filter(c => !taken.has(key(c.name, c.type)))
      if (wanted.length) await tx.category.createMany({ data: wanted.map(c => ({ ...c, userId })) })
      return profile
    })
  } catch (err) {
    if ((err as { code?: string })?.code === 'P2002') {
      return prisma.businessProfile.findUniqueOrThrow({ where: { userId } }) // outra requisição criou antes
    }
    throw err
  }
}
