import { randomUUID } from 'node:crypto'
import path from 'node:path'

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024

export type AttachmentMime = 'application/pdf' | 'image/png' | 'image/jpeg'

const EXT: Record<AttachmentMime, string> = {
  'application/pdf': 'pdf',
  'image/png': 'png',
  'image/jpeg': 'jpg',
}

/** Identifica pelos bytes iniciais (assinatura real). Nome e MIME do cliente nunca são usados. */
export function detectMime(buf: Buffer): AttachmentMime | null {
  if (buf.length >= 5 && buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf'
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png'
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg'
  return null
}

export type UploadCheck = { ok: true; mime: AttachmentMime; ext: string } | { ok: false; error: string }

export function validateUpload(p: { buffer: Buffer; declaredName?: string; declaredMime?: string }): UploadCheck {
  if (p.buffer.length === 0) return { ok: false, error: 'Arquivo vazio' }
  if (p.buffer.length > MAX_ATTACHMENT_BYTES) return { ok: false, error: 'Arquivo maior que 5 MB' }
  const mime = detectMime(p.buffer)
  if (!mime) return { ok: false, error: 'Tipo de arquivo não permitido (use PDF, PNG ou JPEG)' }
  return { ok: true, mime, ext: EXT[mime] }
}

export function storedNameFor(ext: string): string {
  if (!/^(pdf|png|jpg)$/.test(ext)) throw new Error('Extensão inválida')
  return `${randomUUID()}.${ext}`
}

/** Nomes são gerados pelo servidor; qualquer coisa fora desse formato é barrada. */
export function resolveInside(baseDir: string, name: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) || name.includes('..')) throw new Error('Nome de arquivo inválido')
  const base = path.resolve(baseDir)
  const full = path.resolve(base, name)
  if (!full.startsWith(base + path.sep)) throw new Error('Caminho fora do diretório permitido')
  return full
}

/** Lida em tempo de execução (AP-008): a rota responde 503 se não estiver configurada. */
export function getAttachmentsDir(): string | null {
  const dir = process.env.ATTACHMENTS_DIR
  return dir && dir.trim() ? dir : null
}
