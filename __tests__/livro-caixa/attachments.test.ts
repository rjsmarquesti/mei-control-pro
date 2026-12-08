import { test } from 'node:test'
import assert from 'node:assert/strict'
import { detectMime, validateUpload, storedNameFor, resolveInside, MAX_ATTACHMENT_BYTES } from '../../lib/livro-caixa/attachments'

const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(32)])
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)])
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32)])

test('detectMime identifica pela assinatura real, não pela extensão', () => {
  assert.equal(detectMime(PDF), 'application/pdf')
  assert.equal(detectMime(PNG), 'image/png')
  assert.equal(detectMime(JPG), 'image/jpeg')
  assert.equal(detectMime(Buffer.from('<script>alert(1)</script>')), null)
  assert.equal(detectMime(Buffer.from('MZ\x90\x00')), null) // executável Windows
  assert.equal(detectMime(Buffer.alloc(0)), null)
})

test('validateUpload aceita arquivo bom e ignora o nome/MIME que o cliente declara', () => {
  const r = validateUpload({ buffer: PNG, declaredName: 'virus.exe', declaredMime: 'application/x-msdownload' })
  assert.deepEqual(r, { ok: true, mime: 'image/png', ext: 'png' })
})

test('validateUpload recusa vazio, grande demais e conteúdo disfarçado', () => {
  assert.equal(validateUpload({ buffer: Buffer.alloc(0), declaredName: 'a.pdf' }).ok, false)
  const big = Buffer.concat([PDF, Buffer.alloc(MAX_ATTACHMENT_BYTES)])
  assert.equal(validateUpload({ buffer: big, declaredName: 'a.pdf' }).ok, false)
  const fake = Buffer.from('<html><script>alert(1)</script></html>')
  assert.equal(validateUpload({ buffer: fake, declaredName: 'comprovante.pdf', declaredMime: 'application/pdf' }).ok, false)
})

test('storedNameFor gera nome no servidor, sem reaproveitar o nome do cliente', () => {
  const a = storedNameFor('pdf')
  const b = storedNameFor('pdf')
  assert.match(a, /^[0-9a-f-]{36}\.pdf$/)
  assert.notEqual(a, b)
})

test('resolveInside barra path traversal', () => {
  const base = process.platform === 'win32' ? 'C:\\dados\\anexos' : '/dados/anexos'
  assert.ok(resolveInside(base, 'abc.pdf').endsWith('abc.pdf'))
  for (const bad of ['../segredo', '..\\segredo', 'a/../../x', '/etc/passwd', 'C:\\Windows\\x', '']) {
    assert.throws(() => resolveInside(base, bad), /./, `deveria barrar ${bad}`)
  }
})
