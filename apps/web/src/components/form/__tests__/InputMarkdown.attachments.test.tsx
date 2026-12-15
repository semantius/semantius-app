import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DataFormPage } from '@/components/data-table-view/DataFormPage'
import { bootApp, renderInApp } from '@/test/appHarness'
import { db } from '@/test/moduleFixture'
import { testToken } from '@/test/session'
import { callRpc } from '@/lib/apiClient'
import { MAX_FILE_BYTES } from '@/lib/fileEncoding'
import { prepareMarkdownFile } from '@/components/ui-ext/markdown-editor/markdown-editor'
import type { EntityMetadata, JsonSchemaProperty } from '@/types/metadata'

const TINY_PNG = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='),
  (c) => c.charCodeAt(0),
)

function tinyPng(name = 'dot.png') {
  return new File([TINY_PNG], name, { type: 'image/png' })
}

function customerId() {
  return `M${crypto.randomUUID().replace(/-/g, '').slice(0, 4).toUpperCase()}`
}

const created: Array<{ code: string; pk: string; idColumn: string }> = []

async function cleanupCustomers() {
  const rows = created.splice(0)
  await Promise.all(
    rows.map(async (row) => {
      await db(`/files?attached_to=eq.${encodeURIComponent(`customers:${row.pk}`)}`, { method: 'DELETE' })
      await db(`/files?attached_to=eq.${encodeURIComponent(`customers:${row.code}`)}`, { method: 'DELETE' })
      await db(`/customers?${row.idColumn}=eq.${encodeURIComponent(row.pk)}`, { method: 'DELETE' })
    }),
  )
}

function notesTitle(schema: EntityMetadata) {
  const notes = schema.properties?.notes as JsonSchemaProperty | undefined
  return notes?.title || 'Notes'
}

function fieldTitle(schema: EntityMetadata, key: string) {
  return (schema.properties?.[key] as JsonSchemaProperty | undefined)?.title || key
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

describe('markdown attachments against customers', () => {
  let customers: EntityMetadata

  beforeEach(async () => {
    await bootApp()
    customers = await callRpc<EntityMetadata>('get_schema', { p_table_name: 'customers' }, testToken())
    expect(customers.properties?.notes).toMatchObject({ format: 'markdown' })
  })

  afterEach(async () => {
    await cleanupCustomers()
  })

  it('creates a customer with a queued image as an attachable file row', async () => {
    const user = userEvent.setup()
    const id = customerId()
    const idColumn = customers.table?.id_column || 'id'

    renderInApp(<DataFormPage schema={customers} formMode="create" />, {
      initialEntries: ['/nwind/customers/new'],
      anyPath: true,
    })

    const notes = (await screen.findByRole('textbox', { name: notesTitle(customers) })) as HTMLTextAreaElement
    await user.type(screen.getByRole('textbox', { name: new RegExp(fieldTitle(customers, 'customer_id')) }), id)
    await user.type(
      screen.getByRole('textbox', { name: new RegExp(fieldTitle(customers, 'company_name')) }),
      `Markdown ${id}`,
    )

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
      const value = (notes as HTMLTextAreaElement).value
      expect(value).toContain('attachment:pending/')
      expect(value.startsWith('hello world\n![')).toBe(true)
    })

    await user.click(screen.getByRole('button', { name: 'Submit' }))

    await waitFor(async () => {
      const res = await db(`/customers?customer_id=eq.${encodeURIComponent(id)}&select=${idColumn},notes`)
      expect(res.ok).toBe(true)
      const rows = (await res.json()) as Array<Record<string, unknown>>
      expect(rows[0]?.notes).toMatch(/attachment:files\/[^/]+\/content/)
      created.push({ code: id, pk: String(rows[0][idColumn]), idColumn })
    })

    const pk = created[created.length - 1]?.pk
    const filesRes = await db(`/files?attached_to=eq.${encodeURIComponent(`customers:${pk}`)}`)
    expect(filesRes.ok).toBe(true)
    const files = (await filesRes.json()) as unknown[]
    expect(files.length).toBeGreaterThan(0)
  })

  it('edits with a queued file using a single PATCH of the customer', async () => {
    const user = userEvent.setup()
    const id = customerId()
    const idColumn = customers.table?.id_column || 'id'
    const posted = await db('/customers', {
      method: 'POST',
      body: JSON.stringify({ customer_id: id, company_name: `Markdown ${id}` }),
    })
    expect(posted.ok).toBe(true)
    const postedBody = (await posted.json()) as Array<Record<string, unknown>> | Record<string, unknown>
    const row = Array.isArray(postedBody) ? postedBody[0] : postedBody
    const pk = String(row[idColumn])
    created.push({ code: id, pk, idColumn })

    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    renderInApp(<DataFormPage schema={customers} recordId={pk} formMode="edit" />, {
      initialEntries: [`/nwind/customers/${pk}/edit`],
      anyPath: true,
    })

    const notesLabel = notesTitle(customers)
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
        return url.includes('/customers') && (init as RequestInit | undefined)?.method === 'PATCH'
      })
      expect(patches).toHaveLength(1)
    })

    const res = await db(`/customers?${idColumn}=eq.${encodeURIComponent(pk)}&select=notes`)
    const rows = (await res.json()) as Array<{ notes?: string }>
    expect(rows[0]?.notes).toMatch(/attachment:files\/[^/]+\/content/)
  })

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
