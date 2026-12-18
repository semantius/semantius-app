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
import { commentAuthorName, commentCanWrite, userInitials } from '../CommentsThread'
import { arrowTo } from '@/test/menu'

const FILE = 'CommentsThread.test.tsx'

const TINY_PNG = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='),
  (c) => c.charCodeAt(0),
)

function customerCode() {
  return `C${crypto.randomUUID().replace(/-/g, '').slice(0, 4).toUpperCase()}`
}

async function chooseCommentMenuItem(
  ui: ReturnType<typeof userEvent.setup>,
  article: HTMLElement,
  label: string,
) {
  const trigger = within(article).getByRole('button', { name: 'Open menu' })
  trigger.focus()
  await ui.keyboard('{Enter}')
  await waitFor(() => expect(screen.getByRole('menu')).toBeInTheDocument())
  await waitFor(() => expect(document.activeElement?.closest('[role="menu"]')).toBeTruthy())
  await arrowTo(ui, (el) => el.textContent?.trim() === label)
  await ui.keyboard('{Enter}')
}

const created: Array<{ code: string; pk: string; idColumn: string }> = []

async function cleanupCustomers() {
  const rows = created.splice(0)
  await Promise.all(
    rows.map(async (row) => {
      const ref = encodeURIComponent(`customers:${row.pk}`)
      await db(`/comments?attached_to=eq.${ref}`, { method: 'DELETE' })
      await db(`/files?attached_to=eq.${ref}`, { method: 'DELETE' })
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

  it('allows edit and delete only on the signed-in user\'s own comments', () => {
    expect(commentCanWrite({ created_by: 1003 }, 1003, true)).toBe(true)
    expect(commentCanWrite({ created_by: 9 }, 1003, true)).toBe(false)
    expect(commentCanWrite({ created_by: 1003 }, 1003, false)).toBe(false)
    expect(commentCanWrite({ created_by: 1003 }, null, true)).toBe(false)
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

  it('copies markdown from the menu, edits and deletes the author\'s own comment', async () => {
    const idColumn = customers.table?.id_column || 'id'
    const code = customerCode()
    const posted = await db('/customers', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ customer_id: code, company_name: `${FILE} menu ${code}` }),
    })
    expect(posted.ok).toBe(true)
    const postedBody = (await posted.json()) as Array<Record<string, unknown>> | Record<string, unknown>
    const row = Array.isArray(postedBody) ? postedBody[0] : postedBody
    const pk = String(row[idColumn])
    created.push({ code, pk, idColumn })
    const attachedTo = `customers:${pk}`
    const mark = `_vitest_menu_${crypto.randomUUID().slice(0, 8)}`
    const original = `${mark} original **body**`
    const createdComment = await db('/comments', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ attached_to: attachedTo, body: original }),
    })
    expect(createdComment.ok).toBe(true)

    renderInApp(
      <DataFormPage schema={customers} recordId={pk} formMode="edit" />,
      { initialEntries: [`/nwind/customers/${pk}/view`], anyPath: true },
    )
    await screen.findByRole('tab', { name: 'Comments' })
    const thread = await waitFor(() => {
      expect(document.querySelector('[data-slot=attachable-skeleton]')).toBeNull()
      expect(document.querySelector('[data-slot=comments-skeleton]')).toBeNull()
      const found = document.querySelector('[data-slot=comments-thread]') as HTMLElement | null
      expect(found).toBeTruthy()
      return found as HTMLElement
    }, { timeout: 15_000 })
    const article = await waitFor(() => {
      const found = [...thread.querySelectorAll('[data-slot=comment]')].find((node) =>
        (node.textContent || '').includes(mark),
      )
      expect(found).toBeTruthy()
      return found as HTMLElement
    })

    const menu = within(article).getByRole('button', { name: 'Open menu' })
    const ui = userEvent.setup()
    await ui.click(menu)
    const menuEl = await screen.findByRole('menu')
    expect(within(menuEl).getByRole('menuitem', { name: 'Copy markdown' })).toBeTruthy()
    expect(within(menuEl).getByRole('menuitem', { name: 'Edit' })).toBeTruthy()
    expect(within(menuEl).getByRole('menuitem', { name: 'Delete' })).toBeTruthy()

    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    await ui.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    await chooseCommentMenuItem(ui, article, 'Copy markdown')
    expect(writeText).toHaveBeenCalledWith(original)

    await chooseCommentMenuItem(ui, article, 'Edit')
    const editBox = await within(article).findByRole('textbox', { name: 'Write a comment' })
    await ui.clear(editBox)
    const edited = `${mark} edited`
    await ui.type(editBox, edited)
    await ui.click(within(article).getByRole('button', { name: 'Update comment' }))
    await waitFor(() => {
      expect(article.querySelector('[data-slot=comment-edit]')).toBeNull()
      expect(article).toHaveTextContent(edited)
    }, { timeout: 15_000 })

    await chooseCommentMenuItem(ui, article, 'Delete')
    const dialog = await screen.findByRole('alertdialog')
    await ui.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() => {
      const found = [...thread.querySelectorAll('[data-slot=comment]')].filter((node) =>
        (node.textContent || '').includes(mark),
      )
      expect(found.length).toBe(0)
    }, { timeout: 15_000 })
  })

  it('stores a composer image on the parent record like an inline markdown field', async () => {
    expect(customers.attachables?.some((item) => item.entity_name === 'files')).toBe(true)
    const idColumn = customers.table?.id_column || 'id'
    const code = customerCode()
    const posted = await db('/customers', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ customer_id: code, company_name: `${FILE} img ${code}` }),
    })
    expect(posted.ok).toBe(true)
    const postedBody = (await posted.json()) as Array<Record<string, unknown>> | Record<string, unknown>
    const row = Array.isArray(postedBody) ? postedBody[0] : postedBody
    const pk = String(row[idColumn])
    created.push({ code, pk, idColumn })
    const mark = `_vitest_img_${crypto.randomUUID().slice(0, 8)}`

    renderInApp(
      <DataFormPage schema={customers} recordId={pk} formMode="edit" />,
      { initialEntries: [`/nwind/customers/${pk}/view`], anyPath: true },
    )
    await screen.findByRole('tab', { name: 'Comments' })
    const thread = await waitFor(() => {
      expect(document.querySelector('[data-slot=attachable-skeleton]')).toBeNull()
      expect(document.querySelector('[data-slot=comments-skeleton]')).toBeNull()
      const found = document.querySelector('[data-slot=comments-thread]') as HTMLElement | null
      expect(found).toBeTruthy()
      return found as HTMLElement
    }, { timeout: 15_000 })
    const composer = thread.querySelector('[data-slot=comment-composer]') as HTMLElement
    expect(composer).toBeTruthy()

    const attach = await waitFor(() => {
      const button = within(composer).getByRole('button', { name: 'Paste, drop, or click to add files' })
      expect(button).toBeTruthy()
      return button
    }, { timeout: 15_000 })
    expect(attach.querySelector('svg')).toBeTruthy()

    const ui = userEvent.setup()
    const editor = within(composer).getByRole('textbox', { name: 'Write a comment' })
    await ui.click(editor)
    await ui.keyboard(mark)
    const fileInput = composer.querySelector('input[type="file"]') as HTMLInputElement
    expect(fileInput).toBeTruthy()
    await ui.upload(fileInput, new File([TINY_PNG], 'dot.png', { type: 'image/png' }))
    await waitFor(() => {
      expect((editor as HTMLTextAreaElement).value).toContain('attachment:pending/')
    })

    await ui.click(within(composer).getByRole('button', { name: 'Comment' }))
    await waitFor(async () => {
      const res = await db(`/comments?attached_to=eq.${encodeURIComponent(`customers:${pk}`)}&select=body`)
      expect(res.ok).toBe(true)
      const rows = (await res.json()) as Array<{ body?: string }>
      expect(rows.some((item) => String(item.body || '').includes('attachment:files/'))).toBe(true)
      expect(rows.some((item) => String(item.body || '').includes('attachment:pending/'))).toBe(false)
    }, { timeout: 15_000 })

    const filesRes = await db(`/files?attached_to=eq.${encodeURIComponent(`customers:${pk}`)}`)
    expect(filesRes.ok).toBe(true)
    const files = (await filesRes.json()) as unknown[]
    expect(files.length).toBeGreaterThan(0)
  })
})
