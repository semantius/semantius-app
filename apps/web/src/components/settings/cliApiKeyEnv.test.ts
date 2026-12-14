import { describe, expect, it } from 'vitest'
import { cliApiKeyEnv, cliApiKeyHost } from './cliApiKeyEnv'

describe('cliApiKeyHost', () => {
  it('uses https://<org>.semantius.app on cloud', () => {
    expect(cliApiKeyHost('cloud', 'acme', 'https://preview.example.com')).toBe(
      'https://acme.semantius.app',
    )
  })

  it('keeps the page origin on self_hosted', () => {
    expect(cliApiKeyHost('self_hosted', 'acme', 'https://app.example.com')).toBe(
      'https://app.example.com',
    )
  })

  it('keeps the page origin when cloud has no org slug', () => {
    expect(cliApiKeyHost('cloud', undefined, 'https://app.example.com')).toBe(
      'https://app.example.com',
    )
  })
})

describe('cliApiKeyEnv', () => {
  it('is SEMANTIUS_API_KEY=key@origin, with no org line', () => {
    expect(cliApiKeyEnv('sk-abc', 'https://acme.semantius.app')).toBe(
      'SEMANTIUS_API_KEY=sk-abc@https://acme.semantius.app',
    )
    expect(cliApiKeyEnv('sk-abc', 'https://acme.semantius.app')).not.toMatch(/SEMANTIUS_ORG/)
  })
})
