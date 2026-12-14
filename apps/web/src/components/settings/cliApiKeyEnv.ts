/**
 * Env line the API-key created dialog shows for the CLI: the secret plus
 * the web app origin the CLI talks to. Org is not a second variable.
 */
export function cliApiKeyEnv(apiKey: string, origin: string): string {
  return `SEMANTIUS_API_KEY=${apiKey}@${origin}`
}
