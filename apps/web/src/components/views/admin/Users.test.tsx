import { describe, it, expect, beforeEach, afterEach, vi, type MockInstance } from 'vitest'
import userEvent from '@testing-library/user-event'
import { screen, waitFor, within } from '@testing-library/react'
import { bootApp, renderInApp } from '@/test/appHarness'
import { PREFIX, db } from '@/test/moduleFixture'
import { chooseRowMenuItem, findRow } from '@/test/menu'
import { testToken, clearSession } from '@/test/session'
import { disableCollector } from '@/i18n/missing'
import { callRpc } from '@/lib/apiClient'
import { createApiKeyAndExpectCliEnv, deletePrefixedApiKeys } from '@/test/apiKeyCreatedDialog'
import { clearRuntimeEnv } from '@/test/runtimeConfig'
import type { EntityMetadata } from '@/types/metadata'
import { Users } from './Users'

/**
 * The /admin/users override: Add Agent, Is Agent starts on, and Manage API keys
 * on an agent row opens the shared keys card pointed at that user.
 */

type UserRow = { id: number; display_name: string }

async function createAgent(displayName: string): Promise<UserRow> {
  const res = await db('/users', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ display_name: displayName, is_agent: true }),
  })
  expect(res.ok, await res.clone().text()).toBe(true)
  const [row] = (await res.json()) as UserRow[]
  expect(row?.id).toEqual(expect.any(Number))
  return row
}

describe('Users — Add Agent and Is Agent default', () => {
  let metadata: EntityMetadata

  beforeEach(async () => {
    await bootApp()
    disableCollector()
    metadata = await callRpc<EntityMetadata>('get_schema', { p_table_name: 'users' }, testToken())
  })

  afterEach(() => {
    clearSession()
    clearRuntimeEnv()
  })

  it('labels the add button Add Agent', async () => {
    renderInApp(<Users moduleId="admin" table_name="users" recordId="" metadata={metadata} />, {
      initialEntries: ['/admin/users'],
      anyPath: true,
    })
    expect(await screen.findByRole('button', { name: 'Add Agent' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Add User' })).not.toBeInTheDocument()
  })

  it('starts a create form with Is Agent on', async () => {
    const ui = userEvent.setup()
    renderInApp(<Users moduleId="admin" table_name="users" recordId="" metadata={metadata} />, {
      initialEntries: ['/admin/users'],
      anyPath: true,
    })
    await ui.click(await screen.findByRole('button', { name: 'Add Agent' }))
    const isAgent = await screen.findByRole('checkbox', { name: 'Is Agent' })
    expect(isAgent).toHaveAttribute('aria-checked', 'true')
  })
})

describe('Users — Manage API keys', () => {
  let metadata: EntityMetadata
  let fetchSpy: MockInstance<typeof fetch>
  let agent: UserRow | undefined
  const displayName = `${PREFIX}agent_${crypto.randomUUID().slice(0, 8)}`

  beforeEach(async () => {
    await bootApp()
    disableCollector()
    metadata = await callRpc<EntityMetadata>('get_schema', { p_table_name: 'users' }, testToken())
    fetchSpy = vi.spyOn(globalThis, 'fetch')
    agent = undefined
  })

  afterEach(async () => {
    fetchSpy.mockRestore()
    if (agent) await db(`/users?id=eq.${agent.id}`, { method: 'DELETE' })
    clearSession()
    clearRuntimeEnv()
  })

  it('opens the agent keys page from the row menu, reusing the settings card', async () => {
    agent = await createAgent(displayName)
    const ui = userEvent.setup()
    const { router } = renderInApp(
      <Users moduleId="admin" table_name="users" recordId="" metadata={metadata} />,
      { initialEntries: ['/admin/users'], anyPath: true },
    )
    await screen.findByRole('button', { name: 'Add Agent' })
    await findRow(displayName)

    await chooseRowMenuItem(ui, displayName, 'Manage API keys')

    await waitFor(() => expect(router.history.location.pathname).toBe(`/admin/users/${agent!.id}/api-keys`))
    expect(await screen.findByRole('heading', { level: 1, name: displayName })).toBeVisible()
    expect(await screen.findByRole('button', { name: 'Add new API key' })).toBeVisible()
    await waitFor(() => {
      expect(
        fetchSpy.mock.calls.some(([input, init]) => {
          const url = String(input)
          const body = typeof init?.body === 'string' ? init.body : ''
          return url.includes('/rpc/list_api_keys') && body.includes(`"p_user_id":${agent!.id}`)
        }),
      ).toBe(true)
    })
  })

  it('hides Manage API keys under self_hosted', async () => {
    await bootApp({ VITE_BACKEND_TYPE: 'self_hosted' })
    disableCollector()
    agent = await createAgent(displayName)
    const ui = userEvent.setup()
    renderInApp(<Users moduleId="admin" table_name="users" recordId="" metadata={metadata} />, {
      initialEntries: ['/admin/users'],
      anyPath: true,
    })
    await screen.findByRole('button', { name: 'Add Agent' })
    const trigger = within(await findRow(displayName)).getByRole('button', { name: 'Open menu' })
    trigger.focus()
    await ui.keyboard('{Enter}')
    expect(await screen.findByRole('menu')).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Manage API keys' })).not.toBeInTheDocument()
  })

  it('shows the CLI env as SEMANTIUS_API_KEY=key@https://org.semantius.app on an agent key', async () => {
    agent = await createAgent(displayName)
    const ui = userEvent.setup()
    const name = `${PREFIX}cli_env_${crypto.randomUUID().slice(0, 8)}`
    renderInApp(<Users moduleId="admin" table_name="users" recordId="" metadata={metadata} />, {
      initialEntries: ['/admin/users'],
      anyPath: true,
    })
    await screen.findByRole('button', { name: 'Add Agent' })
    await findRow(displayName)
    await chooseRowMenuItem(ui, displayName, 'Manage API keys')
    expect(await screen.findByRole('heading', { level: 1, name: displayName })).toBeVisible()
    try {
      await createApiKeyAndExpectCliEnv(name)
    } finally {
      await deletePrefixedApiKeys(agent.id, `${PREFIX}cli_env_`)
    }
  })
})
