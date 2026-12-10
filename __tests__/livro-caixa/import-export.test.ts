import { test } from 'node:test'
import assert from 'node:assert/strict'
import { importKey, computeKeys, planImport, parseBackup, buildBackup, MAX_IMPORT_ROWS } from '../../lib/livro-caixa/import-export'

const row = (over: Record<string, unknown> = {}) => ({
  date: '2026-01-10', type: 'revenue', description: 'Venda balcão', value: '100.00', category: 'Venda de produtos', status: 'completed', ...over,
})

test('importKey é estável, normaliza texto/valor e isola por usuário', () => {
  const a = importKey('u1', row())
  assert.equal(a, importKey('u1', row({ description: '  VENDA   balcão ', value: '100' })))
  assert.notEqual(a, importKey('u2', row()))
  assert.notEqual(a, importKey('u1', row({ value: '100.01' })))
  assert.notEqual(a, importKey('u1', row({ date: '2026-01-11' })))
  assert.notEqual(a, importKey('u1', row({ type: 'expense' })))
  assert.notEqual(a, importKey('u1', row({ documentNumber: 'NF-1' })))
  assert.match(a, /^[0-9a-f]{64}$/)
})

test('planImport separa novos, duplicados (no banco e no arquivo) e inválidos com a linha', () => {
  const existing = importKey('u1', row())
  const plan = planImport({
    userId: 'u1',
    existingKeys: new Set([existing]),
    rows: [
      row(), // já existe no banco
      row({ description: 'Outra venda' }), // novo
      row({ description: 'Outra venda' }), // repetida no próprio arquivo
      row({ value: 'abc' }), // inválida
      row({ date: '2026-02-30' }), // inválida
      row({ type: 'transfer' }), // inválida
    ],
  })
  assert.equal(plan.toCreate.length, 1)
  assert.equal(plan.toCreate[0].description, 'Outra venda')
  assert.equal(plan.toCreate[0].value, '100.00')
  assert.deepEqual(plan.duplicates.map(x => x.index), [0, 2])
  assert.deepEqual(plan.invalid.map(x => x.index), [3, 4, 5])
  assert.ok(plan.invalid.every(x => x.errors.length > 0))
})

test('planImport ignora userId vindo no arquivo (nunca confia no cliente)', () => {
  const plan = planImport({ userId: 'u1', existingKeys: new Set(), rows: [row({ userId: 'vitima', id: 99 })] })
  assert.equal(plan.toCreate.length, 1)
  assert.equal((plan.toCreate[0] as any).userId, undefined)
  assert.equal((plan.toCreate[0] as any).id, undefined)
})

test('planImport recusa arquivo gigante', () => {
  const rows = Array.from({ length: MAX_IMPORT_ROWS + 1 }, (_, i) => row({ description: `x${i}` }))
  assert.throws(() => planImport({ userId: 'u1', existingKeys: new Set(), rows }))
})

test('backup: ida e volta preserva os dados e valida a versão do formato', () => {
  const json = buildBackup({
    exportedAt: new Date('2026-12-06T12:00:00Z'),
    entries: [{ date: new Date('2026-01-10T00:00:00Z'), type: 'revenue', description: 'Venda', value: '100', category: 'Venda de produtos', status: 'completed', competence: null }],
    categories: [{ name: 'Minha categoria', type: 'expense', archived: true }],
    profile: null,
  })
  const parsed = parseBackup(JSON.parse(JSON.stringify(json)))
  assert.equal(parsed.entries.length, 1)
  assert.equal(parsed.entries[0].date, '2026-01-10')
  assert.equal(parsed.entries[0].value, '100.00')
  assert.equal(parsed.categories[0].archived, true)
})

test('backup: duas vendas idênticas no mesmo dia sobrevivem à restauração', () => {
  const igual = { date: new Date('2026-01-10T00:00:00Z'), type: 'revenue', description: 'Café', value: '5.00', category: 'Venda de produtos', status: 'completed', competence: null }
  const json = buildBackup({ exportedAt: new Date('2026-12-06T12:00:00Z'), entries: [igual, igual, igual], categories: [], profile: null })
  const parsed = parseBackup(JSON.parse(JSON.stringify(json)))
  const plan = planImport({ userId: 'u1', existingKeys: new Set(), rows: parsed.entries })
  assert.equal(plan.toCreate.length, 3)
  assert.equal(plan.duplicates.length, 0)
  // restaurar o mesmo backup de novo não duplica nada
  const again = planImport({ userId: 'u1', existingKeys: new Set(plan.toCreate.map(r => r.importKey)), rows: parsed.entries })
  assert.equal(again.toCreate.length, 0)
  assert.equal(again.duplicates.length, 3)
})

test('computeKeys numera repetidos para casar com lançamentos já existentes no banco', () => {
  const rows = [row(), row(), row({ description: 'Outra' })]
  const keys = computeKeys('u1', rows)
  assert.equal(keys.length, 3)
  assert.equal(new Set(keys).size, 3)
  assert.equal(keys[0], importKey('u1', row())) // 1ª ocorrência = chave base
})

test('backup: recusa versão desconhecida e formato quebrado', () => {
  assert.throws(() => parseBackup({ formatVersion: 99, entries: [] }))
  assert.throws(() => parseBackup({ formatVersion: 1 }))
  assert.throws(() => parseBackup('lixo'))
  assert.throws(() => parseBackup(null))
})
