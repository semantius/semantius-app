/**
 * Parse and rewrite `attachment:` references in markdown text.
 *
 * Images are written as `![name](attachment:<entity>/<id>/<field>)`, other
 * files as `[name](…)`. Each path segment is URI-encoded. A file not yet
 * uploaded is `attachment:pending/<uuid>`.
 */

import { isFilterColumn } from '@/lib/filterColumns'
import { isSyntheticLabelField } from './formDefaults'
import type { Attachable, EntityMetadata, JsonSchemaProperty } from '@/types/metadata'

export const ATTACHMENT_SCHEME = 'attachment:'
const PENDING_ENTITY = 'pending'

export type PendingAttachmentRef = { kind: 'pending'; id: string }
export type SavedAttachmentRef = { kind: 'saved'; entity: string; id: string; field: string }
export type AttachmentRef = PendingAttachmentRef | SavedAttachmentRef

export interface MarkdownAttachableTarget {
  entityName: string
  fileField: string
  idColumn: string
  /** When set, the live API requires this column on create (files.name → 90258). */
  labelColumn?: string
}

export interface PendingMarkdownFile {
  id: string
  file: File
  name: string
  previewUrl: string
}

function encodeSegment(value: string): string {
  return encodeURIComponent(value)
}

function decodeSegment(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

export function formatPendingHref(id: string): string {
  return `${ATTACHMENT_SCHEME}${PENDING_ENTITY}/${encodeSegment(id)}`
}

export function formatSavedHref(entity: string, id: string, field: string): string {
  return `${ATTACHMENT_SCHEME}${encodeSegment(entity)}/${encodeSegment(id)}/${encodeSegment(field)}`
}

export function formatMarkdownFileSnippet(name: string, href: string, image: boolean): string {
  const safe = name.replace(/]/g, '')
  return image ? `![${safe}](${href})` : `[${safe}](${href})`
}

/**
 * Insert a file snippet at the cursor when the current line is blank,
 * otherwise on the next blank line (after the current line, creating one
 * at the end of the text when there is no following line).
 */
export function placeMarkdownFileSnippet(
  value: string,
  cursor: number,
  snippet: string,
): { insertAt: number; text: string; caret: number } {
  const pos = Math.max(0, Math.min(cursor, value.length))
  const lineStart = value.lastIndexOf('\n', pos - 1) + 1
  const nlAfter = value.indexOf('\n', pos)
  const lineEnd = nlAfter === -1 ? value.length : nlAfter
  const lineBlank = value.slice(lineStart, lineEnd).trim() === ''

  let insertAt: number
  if (lineBlank) {
    insertAt = pos
  } else if (nlAfter === -1) {
    insertAt = value.length
  } else {
    insertAt = nlAfter + 1
  }

  const prefix = insertAt > 0 && value.charAt(insertAt - 1) !== '\n' ? '\n' : ''
  const suffix = insertAt < value.length && value.charAt(insertAt) === '\n' ? '' : '\n'
  const text = `${prefix}${snippet}${suffix}`
  return { insertAt, text, caret: insertAt + text.length }
}

export function parseAttachmentHref(href: string | undefined | null): AttachmentRef | null {
  if (!href || !href.startsWith(ATTACHMENT_SCHEME)) return null
  const path = href.slice(ATTACHMENT_SCHEME.length)
  const parts = path.split('/').filter((part) => part.length > 0).map(decodeSegment)
  if (parts.length === 2 && parts[0] === PENDING_ENTITY) {
    return { kind: 'pending', id: parts[1] }
  }
  if (parts.length === 3) {
    return { kind: 'saved', entity: parts[0], id: parts[1], field: parts[2] }
  }
  return null
}

const PENDING_HREF_RE = /attachment:pending\/([^)\s]+)/g

export function findPendingIds(markdown: string): string[] {
  const ids: string[] = []
  PENDING_HREF_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = PENDING_HREF_RE.exec(markdown))) {
    ids.push(decodeSegment(match[1]))
  }
  return ids
}

/**
 * Upload each pending file referenced in `markdown` and rewrite those
 * `attachment:pending/…` hrefs. Failures drop the snippet. Unused queued
 * files are left for the caller.
 */
export async function applyPendingUploadsToMarkdown(
  markdown: string,
  pending: PendingMarkdownFile[],
  upload: (item: PendingMarkdownFile) => Promise<string>,
): Promise<{ text: string; usedIds: string[]; failedIds: string[]; failedNames: string[] }> {
  const byId = new Map(pending.map((item) => [item.id, item]))
  const seen = new Set<string>()
  let text = markdown
  const usedIds: string[] = []
  const failedIds: string[] = []
  const failedNames: string[] = []
  for (const id of findPendingIds(markdown)) {
    if (seen.has(id)) continue
    seen.add(id)
    const item = byId.get(id)
    if (!item) continue
    try {
      const savedHref = await upload(item)
      text = rewritePendingHref(text, id, savedHref)
      usedIds.push(id)
    } catch {
      text = removePendingHref(text, id)
      failedIds.push(id)
      failedNames.push(item.name)
    }
  }
  return { text, usedIds, failedIds, failedNames }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function rewritePendingHref(markdown: string, pendingId: string, savedHref: string): string {
  return markdown.split(formatPendingHref(pendingId)).join(savedHref)
}

export function removePendingHref(markdown: string, pendingId: string): string {
  const href = formatPendingHref(pendingId)
  const pattern = new RegExp(`!?\\[[^\\]]*\\]\\(${escapeRegExp(href)}\\)`, 'g')
  return markdown.replace(pattern, '')
}

export function rewritePendingInFields(
  value: Record<string, unknown>,
  fieldNames: string[],
  pendingId: string,
  savedHref: string,
): Record<string, unknown> {
  const next = { ...value }
  for (const name of fieldNames) {
    const current = next[name]
    if (typeof current === 'string') next[name] = rewritePendingHref(current, pendingId, savedHref)
  }
  return next
}

export function removePendingFromFields(
  value: Record<string, unknown>,
  fieldNames: string[],
  pendingId: string,
): Record<string, unknown> {
  const next = { ...value }
  for (const name of fieldNames) {
    const current = next[name]
    if (typeof current === 'string') next[name] = removePendingHref(current, pendingId)
  }
  return next
}

export function schemaHasMarkdown(
  schema: { properties?: Record<string, { format?: string }> | undefined },
): boolean {
  return Object.values(schema.properties ?? {}).some((property) => property.format === 'markdown')
}

export function markdownFieldNames(
  schema: { properties?: Record<string, { format?: string }> | undefined },
): string[] {
  return Object.entries(schema.properties ?? {})
    .filter(([, property]) => property.format === 'markdown')
    .map(([name]) => name)
}

function isFileFormatField(property: PropertyLike): boolean {
  if (property.format !== 'file') return false
  if (property.writable === false) return false
  if (isSyntheticLabelField(property)) return false
  if (isFilterColumn(property)) return false
  return true
}

function isRequiredProperty(schema: EntityMetadata, key: string, property: PropertyLike): boolean {
  if (schema.required?.includes(key)) return true
  return property.inputMode === 'required'
}

function hasSchemaDefault(property: PropertyLike): boolean {
  return property.default !== undefined && property.default !== null
}

function skippedRequiredKey(schema: EntityMetadata, key: string, fileField: string): boolean {
  if (key === fileField || key === 'attached_to' || key === 'is_parent') return true
  if (key === (schema.table?.id_column ?? 'id')) return true
  return false
}

type PropertyLike = JsonSchemaProperty & { inputMode?: string }

export function qualifyAttachable(schema: EntityMetadata): MarkdownAttachableTarget | null {
  const properties = (schema.properties ?? {}) as Record<string, PropertyLike>
  const fileFields = Object.entries(properties).filter(([, property]) => isFileFormatField(property))
  if (fileFields.length !== 1) return null
  const [fileField] = fileFields[0]

  for (const [key, property] of Object.entries(properties)) {
    if (skippedRequiredKey(schema, key, fileField)) continue
    if (!isRequiredProperty(schema, key, property)) continue
    if (isSyntheticLabelField(property) || isFilterColumn(property)) continue
    if (property.writable === false) continue
    const mode = property.inputMode
    if (mode === 'readonly' || mode === 'disabled' || mode === 'hidden') continue
    if (!hasSchemaDefault(property)) return null
  }

  const idColumn = schema.table?.id_column || 'id'
  const labelColumn = schema.table?.label_column
  const target: MarkdownAttachableTarget = { entityName: schema.table?.table_name || '', fileField, idColumn }
  if (labelColumn && labelColumn !== fileField && properties[labelColumn]) {
    target.labelColumn = labelColumn
  }
  return target.entityName ? target : null
}

/**
 * The first attachable, in schema order, that has exactly one `file` field
 * and whose other required fields all have defaults.
 */
export function pickMarkdownAttachable(
  attachables: Attachable[] | undefined,
  schemas: Array<EntityMetadata | undefined>,
): MarkdownAttachableTarget | null {
  if (!attachables || attachables.length === 0) return null
  for (let i = 0; i < attachables.length; i++) {
    const schema = schemas[i]
    if (!schema) continue
    const qualified = qualifyAttachable(schema)
    if (qualified) {
      return { ...qualified, entityName: attachables[i].entity_name }
    }
  }
  return null
}
