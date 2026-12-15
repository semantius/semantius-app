import { describe, expect, it } from 'vitest'
import type { Attachable, EntityMetadata } from '@/types/metadata'
import {
  findPendingIds,
  formatMarkdownFileSnippet,
  formatPendingHref,
  formatSavedHref,
  parseAttachmentHref,
  pickMarkdownAttachable,
  qualifyAttachable,
  removePendingFromFields,
  removePendingHref,
  rewritePendingHref,
  rewritePendingInFields,
  schemaHasMarkdown,
  markdownFieldNames,
} from './markdownAttachments'

const filesSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid', writable: false },
    attached_to: { type: 'string', format: 'text' },
    is_parent: { type: 'boolean', format: 'boolean' },
    name: { type: 'string', format: 'text', inputMode: 'required', default: '' },
    content: { type: 'object', format: 'file' },
  },
  required: [],
  table: { table_name: 'files', id_column: 'id', label_column: 'name' },
} as unknown as EntityMetadata

const commentsSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid', writable: false },
    attached_to: { type: 'string', format: 'text' },
    body: { type: 'string', format: 'markdown', default: '' },
  },
  table: { table_name: 'comments', id_column: 'id' },
} as unknown as EntityMetadata

const tasksSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid', writable: false },
    attached_to: { type: 'string', format: 'text' },
    title: { type: 'string', format: 'text', inputMode: 'required' },
  },
  table: { table_name: 'tasks', id_column: 'id' },
} as unknown as EntityMetadata

const attachables: Attachable[] = [
  { entity_name: 'comments', singular_label: 'Comment', plural_label: 'Comments' },
  { entity_name: 'files', singular_label: 'File', plural_label: 'Files' },
  { entity_name: 'tasks', singular_label: 'Task', plural_label: 'Tasks' },
]

describe('attachment hrefs', () => {
  it('parses pending and saved references, encoding each segment', () => {
    const pendingId = 'a b/c'
    const pending = formatPendingHref(pendingId)
    expect(pending).toBe('attachment:pending/a%20b%2Fc')
    expect(parseAttachmentHref(pending)).toEqual({ kind: 'pending', id: pendingId })

    const saved = formatSavedHref('files', 'id/1', 'content')
    expect(saved).toBe('attachment:files/id%2F1/content')
    expect(parseAttachmentHref(saved)).toEqual({
      kind: 'saved',
      entity: 'files',
      id: 'id/1',
      field: 'content',
    })
  })

  it('writes an image snippet with a bang and a file snippet without one', () => {
    expect(formatMarkdownFileSnippet('dot.png', 'attachment:pending/1', true)).toBe(
      '![dot.png](attachment:pending/1)',
    )
    expect(formatMarkdownFileSnippet('notes.pdf', 'attachment:pending/1', false)).toBe(
      '[notes.pdf](attachment:pending/1)',
    )
  })

  it('finds, rewrites, and removes pending references in markdown fields', () => {
    const id = 'abc-1'
    const markdown = `See ![dot.png](${formatPendingHref(id)}) and more`
    expect(findPendingIds(markdown)).toEqual([id])

    const saved = formatSavedHref('files', 'xyz', 'content')
    const rewritten = rewritePendingHref(markdown, id, saved)
    expect(rewritten).toContain(saved)
    expect(rewritten).not.toContain(formatPendingHref(id))

    expect(removePendingHref(markdown, id).trim()).toBe('See  and more')

    const fields = rewritePendingInFields({ notes: markdown, other: 1 }, ['notes'], id, saved)
    expect(fields.notes).toContain(saved)
    expect(fields.other).toBe(1)

    const cleared = removePendingFromFields({ notes: markdown }, ['notes'], id)
    expect(String(cleared.notes)).not.toContain(formatPendingHref(id))
  })
})

describe('qualifyAttachable', () => {
  it('accepts an attachable with exactly one file field and defaults on other required fields', () => {
    const target = qualifyAttachable(filesSchema)
    expect(target).toEqual({
      entityName: 'files',
      fileField: 'content',
      idColumn: 'id',
      labelColumn: 'name',
    })
  })

  it('rejects a markdown attachable with no file field', () => {
    expect(qualifyAttachable(commentsSchema)).toBeNull()
  })

  it('rejects a required field that has no default', () => {
    expect(qualifyAttachable(tasksSchema)).toBeNull()
  })

  it('rejects two file fields', () => {
    expect(
      qualifyAttachable({
        ...filesSchema,
        properties: {
          ...filesSchema.properties,
          extra: { type: 'object', format: 'file' },
        },
      }),
    ).toBeNull()
  })

  it('picks the first qualifying attachable in schema order', () => {
    expect(
      pickMarkdownAttachable(attachables, [commentsSchema, filesSchema, tasksSchema]),
    ).toEqual({
      entityName: 'files',
      fileField: 'content',
      idColumn: 'id',
      labelColumn: 'name',
    })
  })
})

describe('schema markdown detection', () => {
  it('names markdown properties', () => {
    const schema = {
      properties: {
        notes: { format: 'markdown' },
        name: { format: 'text' },
        body: { format: 'markdown' },
      },
    }
    expect(schemaHasMarkdown(schema)).toBe(true)
    expect(markdownFieldNames(schema)).toEqual(['notes', 'body'])
    expect(schemaHasMarkdown({ properties: { name: { format: 'text' } } })).toBe(false)
  })
})
