import { describe, expect, it } from 'vitest'
import { cliApiKeyEnv } from './cliApiKeyEnv'

describe('cliApiKeyEnv', () => {
  it('is SEMANTIUS_API_KEY=key@origin, with no org line', () => {
    expect(cliApiKeyEnv('sk-abc', 'https://app.example.com')).toBe(
      'SEMANTIUS_API_KEY=sk-abc@https://app.example.com',
    )
    expect(cliApiKeyEnv('sk-abc', 'https://app.example.com')).not.toMatch(/SEMANTIUS_ORG/)
  })
})
