import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DataFormPage } from '@/components/data-table-view/DataFormPage'
import { EntityView } from '@/components/views/EntityView'
import { bootApp, renderInApp } from '@/test/appHarness'
import { db } from '@/test/moduleFixture'
import { disableCollector } from '@/i18n/missing'
import { testToken } from '@/test/session'
import { callRpc } from '@/lib/apiClient'
import type { EntityMetadata } from '@/types/metadata'
import { commentAuthorName, userInitials } from '../CommentsThread'

const FILE = 'CommentsThread.test.tsx'

function customerCode() {
  return `C${crypto.randomUUID().replace(/-/g, '').slice(0, 4).toUpperCase()}`
}

const created: Array<{ code: string; pk: string; idColumn: string }> = []

async function cleanupCustomers() {
  const rows = created.splice(0)
  await Promise.all(
    rows.map(async (row) => {
      const ref = encodeURIComponent(`customers:${row.pk}`)
      await db(`/comments?attached_to=eq.${ref}`, { method: 'DELETE' })
      await db(`/customers?${row.idColumn}=eq.${encodeURIComponent(row.pk)}`, { method: 'DELETE' })
    }),
  )
}

describe('commentAuthorName / userInitials', () => {
  it('reads a string label and a nested display_name', () => {
    expect(commentAuthorName({ created_by_label: 'James Cook' })).toBe('James Cook')
    expect(commentAuthorName({ created_by_label: { display_name: 'Ada Lovelace' } })).toBe('Ada Lovelace')
    expect(commentAuthorName({ created_by_label: '  ' })).toBe('')
  })

  it('builds initials the way the sidebar avatar does', () => {
    expect(userInitials('James Cook')).toBe('JC')
    expect(userInitials('Ada')).toBe('A')
    expect(userInitials('')).toBe('U')
  })
})

describe('embedded comments thread', () => {
  let customers: EntityMetadata
  let comments: EntityMetadata
  let fetchSpy: MockInstance<typeof fetch>

  beforeEach(async () => {
    await bootApp()
    disableCollector()
    customers = await callRpc<EntityMetadata>('get_schema', { p_table_name: 'customers' }, testToken())
    comments = await callRpc<EntityMetadata>('get_schema', { p_table_name: 'comments' }, testToken())
    fetchSpy = vi.spyOn(globalThis, 'fetch')
  })

  afterEach(async () => {
    await cleanupCustomers()
  })

  it('lists attached comments oldest-first with markdown, author, and an inline composer', async () => {
    const idColumn = customers.table?.id_column || 'id'
    const code = customerCode()
    const posted = await db('/customers', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ customer_id: code, company_name: `${FILE} ${code}` }),
    })
    expect(posted.ok).toBe(true)
    const postedBody = (await posted.json()) as Array<Record<string, unknown>> | Record<string, unknown>
    const row = Array.isArray(postedBody) ? postedBody[0] : postedBody
    const pk = String(row[idColumn])
    created.push({ code, pk, idColumn })
    const attachedTo = `customers:${pk}`
    const mark = `_vitest_cmt_${crypto.randomUUID().slice(0, 8)}`

    const older = await db('/comments', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        attached_to: attachedTo,
        body: `${mark} older\n\n**bold-mark**`,
      }),
    })
    expect(older.ok).toBe(true)
    const newer = await db('/comments', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        attached_to: attachedTo,
        body: `${mark} newer\n\n# Heading mark`,
      }),
    })
    expect(newer.ok).toBe(true)

    renderInApp(
      <DataFormPage schema={customers} recordId={pk} formMode="edit" />,
      { initialEntries: [`/nwind/customers/${pk}/view`], anyPath: true },
    )

    await screen.findByRole('tab', { name: 'Comments' })
    await waitFor(() => {
      expect(document.querySelector('[data-slot=attachable-skeleton]')).toBeNull()
      expect(document.querySelector('[data-slot=comments-skeleton]')).toBeNull()
    }, { timeout: 15_000 })

    const thread = document.querySelector('[data-slot=comments-thread]') as HTMLElement
    expect(thread).toBeTruthy()
    expect(thread.querySelector('table')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Add Comment' })).toBeNull()

    await waitFor(() => {
      const requested = fetchSpy.mock.calls.some(([input]) => {
        const url = String(input)
        return (
          url.includes('/comments?') &&
          url.includes('comments_links!inner()') &&
          url.includes('comments_links.attached_to=eq.') &&
          url.includes('order=created_at.asc')
        )
      })
      expect(requested).toBe(true)
    })

    const articles = await waitFor(() => {
      const found = [...thread.querySelectorAll('[data-slot=comment]')].filter((node) =>
        (node.textContent || '').includes(mark),
      )
      expect(found.length).toBe(2)
      return found as HTMLElement[]
    })
    expect(articles[0]).toHaveTextContent(`${mark} older`)
    expect(articles[1]).toHaveTextContent(`${mark} newer`)
    expect(articles[0].querySelector('strong')).toHaveTextContent('bold-mark')
    expect(articles[1].querySelector('h1')).toHaveTextContent('Heading mark')
    expect(articles[0]).toHaveTextContent('James Cook')
    expect(within(articles[0]).getByText('JC')).toBeTruthy()

    const composer = thread.querySelector('[data-slot=comment-composer]') as HTMLElement
    expect(composer).toBeTruthy()
    const commentButton = within(composer).getByRole('button', { name: 'Comment' })
    expect(commentButton).toBeDisabled()

    const ui = userEvent.setup()
    const editor = within(composer).getByRole('textbox', { name: 'Write a comment' })
    const postedBodyText = `${mark} from-composer`
    await ui.type(editor, postedBodyText)
    expect(commentButton).toBeEnabled()
    await ui.click(commentButton)

    await waitFor(() => {
      const found = [...thread.querySelectorAll('[data-slot=comment]')].filter((node) =>
        (node.textContent || '').includes(postedBodyText),
      )
      expect(found.length).toBe(1)
    }, { timeout: 15_000 })
    const after = [...thread.querySelectorAll('[data-slot=comment]')].filter((node) =>
      (node.textContent || '').includes(mark),
    )
    expect(after.at(-1)).toHaveTextContent(postedBodyText)
    expect(editor).toHaveValue('')
  })

  it('leaves the standalone comments page on the generic grid', async () => {
    renderInApp(
      <EntityView moduleId="admin" table_name="comments" recordId="" metadata={comments} />,
      { initialEntries: ['/admin/comments'], anyPath: true },
    )
    expect(await screen.findByRole('button', { name: 'Add Comment' })).toBeTruthy()
    expect(document.querySelector('[data-slot=comments-thread]')).toBeNull()
    expect(document.querySelector('[data-slot=comment-composer]')).toBeNull()
  })
})
