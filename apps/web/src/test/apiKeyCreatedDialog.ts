import userEvent from '@testing-library/user-event'
import { screen, waitFor, within } from '@testing-library/react'
import { expect, inject } from 'vitest'
import { callRpc } from '@/lib/apiClient'
import { testToken } from './session'
import { cliApiKeyEnv } from '@/components/settings/cliApiKeyEnv'

/**
 * Create an API key through the card's dialogs and assert the CLI env line
 * is `SEMANTIUS_API_KEY=<key>@https://<org>.semantius.app` on cloud, plus the
 * agent instruction block, with no org variable.
 */
export async function createApiKeyAndExpectCliEnv(name: string): Promise<void> {
  const ui = userEvent.setup()
  await ui.click(await screen.findByRole('button', { name: 'Add new API key' }))
  const create = await screen.findByRole('dialog', { name: 'Create API Key' })
  await ui.type(within(create).getByRole('textbox'), name)
  await ui.click(within(create).getByRole('button', { name: 'Create' }))

  const created = await screen.findByRole('dialog', { name: 'API Key Created' })
  const host = `https://${inject('orgSlug')}.semantius.app`
  await waitFor(() => {
    const codes = [...created.querySelectorAll('code')].map((el) => el.textContent ?? '')
    expect(codes).toHaveLength(3)
    const [rawKey, env, agent] = codes
    expect(rawKey).toMatch(/^(sk|uk)-/)
    expect(env).toBe(cliApiKeyEnv(rawKey, host))
    expect(env).not.toMatch(/SEMANTIUS_ORG/)
    expect(screen.getByText('For your agent')).toBeVisible()
    expect(agent).toBe(`Store the following environment variable to access Semantius\n${env}`)
  })
}

export async function deletePrefixedApiKeys(userId: number, prefix: string): Promise<void> {
  const keys = await callRpc<{ key_id: string; description: string }[]>(
    'list_api_keys',
    { p_user_id: userId },
    testToken(),
  )
  for (const key of keys ?? []) {
    if (key.description.startsWith(prefix)) {
      await callRpc('delete_api_key', { p_key_id: key.key_id }, testToken())
    }
  }
}
