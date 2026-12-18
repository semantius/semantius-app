import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DataFormPage } from '@/components/data-table-view/DataFormPage'
import { bootApp, renderInApp } from '@/test/appHarness'
import {
  TABLE_PREFIX,
  db,
  deleteVitestModules,
  moduleFixture,
} from '@/test/moduleFixture'
import { disableCollector } from '@/i18n/missing'
import { testToken } from '@/test/session'
import { callRpc } from '@/lib/apiClient'
import { getConfig } from '@/lib/config'
import { MAX_FILE_BYTES } from '@/lib/fileEncoding'
import { prepareMarkdownFile } from '@/components/ui-ext/markdown-editor/markdown-editor'
import type { EntityMetadata, JsonSchemaProperty } from '@/types/metadata'

const FILE = 'InputMarkdown.attachments.test.tsx'
const REFRESH_TIMEOUT_MS = 60_000

const TINY_PNG = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='),
  (c) => c.charCodeAt(0),
)

function tinyPng(name = 'dot.png') {
  return new File([TINY_PNG], name, { type: 'image/png' })
}

function markdownTitle(schema: EntityMetadata, field: string) {
  return (schema.properties?.[field] as JsonSchemaProperty | undefined)?.title || field
}

async function waitForTable(table: string) {
  const tenant = getConfig().tenantName
  const refresh = () =>
    fetch(`https://${tenant}.semantius.cloud/refresh-schema-cache`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${testToken()}`, 'Content-Type': 'application/json' },
      body: '{}',
    })
  await refresh()
  const deadline = Date.now() + REFRESH_TIMEOUT_MS
  for (;;) {
    const probe = await db(`/${table}?limit=1`)
    if (probe.ok) return
    if (Date.now() > deadline) throw new Error(`${table} never appeared in the schema cache`)
    await new Promise((resolve) => setTimeout(resolve, 2000))
    await refresh()
  }
}

async function noisyJpegOverLimit(): Promise<File> {
  const size = 2800
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('no canvas')
  const imageData = ctx.createImageData(size, size)
  const data = imageData.data
  for (let i = 0; i < data.length; i += 4) {
    const n = (i * 1103515245 + 12345) >>> 0
    data[i] = n & 255
    data[i + 1] = (n >>> 8) & 255
    data[i + 2] = (n >>> 16) & 255
    data[i + 3] = 255
  }
  ctx.putImageData(imageData, 0, 0)
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, 'image/jpeg', 1)
  })
  if (!blob) throw new Error('no blob')
  const file = new File([blob], 'huge.jpg', { type: 'image/jpeg' })
  if (file.size <= MAX_FILE_BYTES) {
    const padded = new Uint8Array(MAX_FILE_BYTES + 64 * 1024)
    padded.set(new Uint8Array(await blob.arrayBuffer()))
    return new File([padded], 'huge.jpg', { type: 'image/jpeg' })
  }
  return file
}

describe('prepareMarkdownFile', () => {
  it('shrinks an oversize image below the limit and rejects an oversize non-image', async () => {
    const image = await noisyJpegOverLimit()
    expect(image.size).toBeGreaterThan(MAX_FILE_BYTES)
    const shrunk = await prepareMarkdownFile(image)
    expect(shrunk.size).toBeLessThanOrEqual(MAX_FILE_BYTES)
    expect(shrunk.type).toBe('image/jpeg')

    const pdf = new File([new Uint8Array(MAX_FILE_BYTES + 1)], 'notes.pdf', { type: 'application/pdf' })
    await expect(prepareMarkdownFile(pdf)).rejects.toThrow('too-large')
  })
})

/**
 * Northwind `customers` no longer has a markdown column. The attach-from-markdown
 * contract still needs a host that has both a markdown field and a files
 * attachable, so this file builds a managed fixture entity for that pairing.
 */
describe('markdown attachments against a files-attachable host', () => {
  let host: EntityMetadata
  let tableName: string
  const created: string[] = []

  beforeAll(async () => {
    await bootApp()
    disableCollector()
    const fixture = moduleFixture(FILE)
    tableName = `${TABLE_PREFIX}md_${crypto.randomUUID().slice(0, 8)}`
    const modRes = await db('/modules', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(fixture),
    })
    expect(modRes.ok, await modRes.clone().text()).toBe(true)
    const [mod] = (await modRes.json()) as Array<{ id: number }>
    const entRes = await db('/entities', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        table_name: tableName,
        singular: 'mdhost',
        plural: 'mdhosts',
        singular_label: 'Markdown host',
        plural_label: 'Markdown hosts',
        module_id: mod.id,
        id_column: 'id',
        label_column: 'name',
        managed: true,
      }),
    })
    expect(entRes.ok, await entRes.clone().text()).toBe(true)
    const notesRes = await db('/fields', {
      method: 'POST',
      body: JSON.stringify({
        table_name: tableName,
        field_name: 'notes',
        title: 'Notes',
        format: 'markdown',
        input_type: 'default',
      }),
    })
    expect(notesRes.ok, await notesRes.clone().text()).toBe(true)
    const linkRes = await db('/entity_attachables', {
      method: 'POST',
      body: JSON.stringify({ target: tableName, attachable: 'files' }),
    })
    expect(linkRes.ok, await linkRes.clone().text()).toBe(true)
    await waitForTable(tableName)
  }, 120_000)

  beforeEach(async () => {
    await bootApp()
    disableCollector()
    host = await callRpc<EntityMetadata>('get_schema', { p_table_name: tableName }, testToken())
    expect(host.properties?.notes).toMatchObject({ format: 'markdown' })
    expect(host.attachables?.some((item) => item.entity_name === 'files')).toBe(true)
  })

  afterAll(async () => {
    await Promise.all(
      created.map(async (id) => {
        await db(`/files?attached_to=eq.${encodeURIComponent(`${tableName}:${id}`)}`, { method: 'DELETE' })
      }),
    )
    await deleteVitestModules()
  }, 60_000)

  it('creates a record with a queued image as an attachable file row', async () => {
    const user = userEvent.setup()
    const idColumn = host.table?.id_column || 'id'
    const notesLabel = markdownTitle(host, 'notes')

    renderInApp(<DataFormPage schema={host} formMode="create" />, {
      initialEntries: [`/admin/${tableName}/new`],
      anyPath: true,
    })

    const notes = (await screen.findByRole('textbox', { name: notesLabel })) as HTMLTextAreaElement
    await user.type(screen.getByRole('textbox', { name: new RegExp(markdownTitle(host, 'name')) }), `Markdown ${tableName}`)

    const attach = await screen.findByRole('button', { name: 'Paste, drop, or click to add files' })
    expect(attach.querySelector('svg')).toBeTruthy()
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement
    expect(fileInput).toBeTruthy()
    await user.click(notes)
    await user.keyboard('hello world')
    notes.setSelectionRange(5, 5)
    notes.dispatchEvent(new Event('select', { bubbles: true }))
    await user.upload(fileInput, tinyPng())
    await waitFor(() => {
      const value = notes.value
      expect(value).toContain('attachment:pending/')
      expect(value.startsWith('hello world\n![')).toBe(true)
    })

    await user.click(screen.getByRole('button', { name: 'Submit' }))

    await waitFor(async () => {
      const res = await db(`/${tableName}?select=${idColumn},notes&limit=1&order=${idColumn}.desc`)
      expect(res.ok).toBe(true)
      const rows = (await res.json()) as Array<Record<string, unknown>>
      expect(rows[0]?.notes).toMatch(/attachment:files\/[^/]+\/content/)
      created.push(String(rows[0][idColumn]))
    })

    const pk = created[created.length - 1]
    const filesRes = await db(`/files?attached_to=eq.${encodeURIComponent(`${tableName}:${pk}`)}`)
    expect(filesRes.ok).toBe(true)
    const files = (await filesRes.json()) as unknown[]
    expect(files.length).toBeGreaterThan(0)
  })

  it('edits with a queued file using a single PATCH of the host record', async () => {
    const user = userEvent.setup()
    const idColumn = host.table?.id_column || 'id'
    const posted = await db(`/${tableName}`, {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ name: `Markdown edit ${tableName}` }),
    })
    expect(posted.ok, await posted.clone().text()).toBe(true)
    const postedBody = (await posted.json()) as Array<Record<string, unknown>> | Record<string, unknown>
    const row = Array.isArray(postedBody) ? postedBody[0] : postedBody
    const pk = String(row[idColumn])
    created.push(pk)

    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    renderInApp(<DataFormPage schema={host} recordId={pk} formMode="edit" />, {
      initialEntries: [`/admin/${tableName}/${pk}/edit`],
      anyPath: true,
    })

    const notesLabel = markdownTitle(host, 'notes')
    await user.click(await screen.findByRole('button', { name: `Edit ${notesLabel}` }))
    const notes = await screen.findByRole('textbox', { name: notesLabel })
    expect(await screen.findByText('Paste, drop, or click to add files')).toBeInTheDocument()
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement
    await user.upload(fileInput, tinyPng('edit.png'))
    await waitFor(() => {
      expect((notes as HTMLTextAreaElement).value).toContain('attachment:pending/')
    })

    fetchSpy.mockClear()
    await user.click(screen.getByRole('button', { name: 'Submit' }))

    await waitFor(() => {
      const patches = fetchSpy.mock.calls.filter(([input, init]) => {
        const url = String(input)
        return url.includes(`/${tableName}`) && (init as RequestInit | undefined)?.method === 'PATCH'
      })
      expect(patches).toHaveLength(1)
    })

    const res = await db(`/${tableName}?${idColumn}=eq.${encodeURIComponent(pk)}&select=notes`)
    const rows = (await res.json()) as Array<{ notes?: string }>
    expect(rows[0]?.notes).toMatch(/attachment:files\/[^/]+\/content/)
  })
})
