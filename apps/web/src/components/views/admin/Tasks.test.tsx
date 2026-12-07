import { describe, it, expect, beforeEach, afterEach, vi, type MockInstance } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import { bootApp, renderInApp } from '@/test/appHarness'
import { PREFIX, db } from '@/test/moduleFixture'
import { findRow } from '@/test/menu'
import { testToken } from '@/test/session'
import { disableCollector } from '@/i18n/missing'
import { callRpc } from '@/lib/apiClient'
import type { EntityMetadata } from '@/types/metadata'
import { Tasks } from './Tasks'

/**
 * /admin/tasks is the signed-in user's inbox: the grid reads `/rpc/my_tasks`
 * and still uses the tasks schema for columns and the record form.
 *
 * The fetch spy is call-through — it replaces nothing — and exists to show
 * which path the grid addressed. A mock that returned rows would pass even if
 * the override never reached the wire.
 */

describe('Tasks — the my_tasks inbox grid', () => {
  let metadata: EntityMetadata
  let fetchSpy: MockInstance<typeof fetch>
  let taskId: string | undefined

  beforeEach(async () => {
    await bootApp()
    // Tenant task titles must not reach the language index.
    disableCollector()
    metadata = await callRpc<EntityMetadata>('get_schema', { p_table_name: 'tasks' }, testToken())
    fetchSpy = vi.spyOn(globalThis, 'fetch')
    taskId = undefined
  })

  afterEach(async () => {
    fetchSpy.mockRestore()
    if (taskId) await db(`/tasks?id=eq.${encodeURIComponent(taskId)}`, { method: 'DELETE' })
  })

  it('loads rows from /rpc/my_tasks, not GET /tasks', async () => {
    const { queryClient } = renderInApp(
      <Tasks moduleId="admin" table_name="tasks" recordId="" metadata={metadata} />,
    )

    expect(await screen.findByRole('heading', { level: 1, name: 'Tasks' })).toBeVisible()
    await waitFor(() => expect(queryClient.isFetching()).toBe(0), { timeout: 20000 })

    expect(fetchSpy.mock.calls.some(([input]) => String(input).includes('/rpc/my_tasks'))).toBe(true)
    expect(
      fetchSpy.mock.calls.some(([input]) => {
        const path = new URL(String(input), 'http://local').pathname
        return path.endsWith('/tasks') && !path.includes('/rpc/')
      }),
    ).toBe(false)
  })

  it('does not draw Assigned User, which is the signed-in user on every row', async () => {
    const title = `${PREFIX}hide_assigned_user_${crypto.randomUUID().slice(0, 8)}`
    const me = await callRpc<{ user_id: number }>('get_userinfo', {}, testToken())
    const created = await db('/tasks', {
      method: 'POST',
      body: JSON.stringify({
        title,
        status: 10,
        priority: 30,
        assigned_user: me.user_id,
      }),
    })
    expect(created.ok, await created.clone().text()).toBe(true)
    const [row] = (await created.json()) as { id: string }[]
    taskId = row.id

    renderInApp(<Tasks moduleId="admin" table_name="tasks" recordId="" metadata={metadata} />)

    const gridRow = await findRow(title)
    const table = gridRow.closest('table')
    expect(table).toBeTruthy()
    expect(within(table!).getByRole('button', { name: /^title$/i })).toBeVisible()
    expect(within(table!).queryByRole('button', { name: /^assigned user$/i })).toBeNull()
    expect(within(table!).queryByRole('button', { name: /^user$/i })).toBeNull()
  })
})
