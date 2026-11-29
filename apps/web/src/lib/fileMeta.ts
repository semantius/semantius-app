/**
 * The catalog `file` format: a JSON object that carries a file's metadata,
 * and on write only, its bytes.
 *
 * Empty is `{}`. A just-chosen file is posted as
 * `{ content, file_name?, content_type?, size }`. `content` is write-only
 * base64 — the bytes live in another table, so a response never includes it.
 * A persisted value is therefore metadata without `content`; the form shows
 * the name and must not post the object back unless the user clears it to
 * `{}` or picks a new file. This module only has to tell those three states
 * apart.
 */

import { bytesToBase64 } from './fileEncoding'

export interface FileMeta {
  /** Write-only. The file's bytes as base64; never stored on the record. */
  content?: string
  /** Download name. The field name is used when this is missing or empty. */
  file_name?: string
  /** Used as Content-Type when it is a well-formed media type. */
  content_type?: string
  /** Byte count. The database overwrites whatever the client sends. */
  size?: number
  /**
   * Storage identity of a persisted file. `get_file_url` needs all three;
   * a just-chosen file does not have them yet.
   */
  id?: string
  field?: string
  entity?: string
  sha256?: string
}

/** Coerce a form or API value into metadata, or `undefined` if it is not an object. */
export function parseFileMeta(value: unknown): FileMeta | undefined {
  let parsed: unknown = value
  if (typeof parsed === 'string') {
    const trimmed = parsed.trim()
    if (trimmed === '') return undefined
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      return undefined
    }
  }
  if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
  return parsed as FileMeta
}

export function hasPendingContent(meta: FileMeta | undefined): boolean {
  return typeof meta?.content === 'string' && meta.content.length > 0
}

/**
 * A value the database already holds: metadata, no bytes. Posting it again
 * would be a new upload with no `content`.
 */
export function isPersistedFileMeta(value: unknown): boolean {
  const meta = parseFileMeta(value)
  if (!meta || hasPendingContent(meta)) return false
  return fileMetaName(meta) !== ''
    || (typeof meta.content_type === 'string' && meta.content_type !== '')
    || typeof meta.size === 'number'
}

/** `{}`, null, a non-object, or metadata with neither a name nor pending bytes. */
export function isEmptyFileMeta(value: unknown): boolean {
  const meta = parseFileMeta(value)
  if (!meta) return true
  return !hasPendingContent(meta) && !isPersistedFileMeta(meta)
}

export function fileMetaName(meta: FileMeta | undefined, fallback = ''): string {
  const name = typeof meta?.file_name === 'string' ? meta.file_name.trim() : ''
  return name || fallback
}

/**
 * Grid cell: first 15 characters of a file name. A timestamp column is about
 * that wide; a 100-character download name must not stretch the table. The
 * full name belongs on `title`, not in the cell.
 */
export const FILE_GRID_NAME_MAX_CHARS = 15

export function fileMetaGridLabel(name: string): string {
  if (name.length <= FILE_GRID_NAME_MAX_CHARS) return name
  return `${name.slice(0, FILE_GRID_NAME_MAX_CHARS)}…`
}

export function fileMetaFromFile(file: Pick<File, 'name' | 'type'>, bytes: Uint8Array): FileMeta {
  const meta: FileMeta = {
    content: bytesToBase64(bytes),
    size: bytes.length,
  }
  if (file.name) meta.file_name = file.name
  if (file.type) meta.content_type = file.type
  return meta
}
