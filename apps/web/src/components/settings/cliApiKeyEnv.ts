/**
 * Host the CLI env value points at. Cloud tenants use the stable
 * `https://<org>.semantius.app` origin, not whichever preview or custom
 * domain the operator currently has open. Self-hosted (and cloud with no
 * org slug) keeps the page origin.
 */
export function cliApiKeyHost(
  backendType: string,
  tenantName: string | undefined,
  origin: string,
): string {
  if (backendType === 'cloud' && tenantName) {
    return `https://${tenantName}.semantius.app`
  }
  return origin
}

/**
 * Env line the API-key created dialog shows for the CLI: the secret plus
 * the host the CLI talks to. Org is not a second variable.
 */
export function cliApiKeyEnv(apiKey: string, origin: string): string {
  return `SEMANTIUS_API_KEY=${apiKey}@${origin}`
}
