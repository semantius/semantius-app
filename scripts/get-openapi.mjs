/**
 * Download the tenant's PostgREST OpenAPI document to `openapi.json` at the
 * repository root.
 *
 *   pnpm get-openapi
 *
 * Three steps, each the same one the app or the test tooling already takes:
 *   1. mint an access token with scripts/mint-token.mjs (SEMANTIUS_API_KEY);
 *   2. resolve the API base the way lib/config.ts does on the control-plane
 *      path: `postgrest_url` from api.semantius.cloud/organization/<org>,
 *      where <org> is VITE_CONTROL_PLANE_ORG;
 *   3. GET `<postgrest_url>/openapi.json` with the token as a bearer.
 *
 * Runs under `dotenvx run --` (the package script does that) so the encrypted
 * SEMANTIUS_API_KEY is available. No dependencies beyond Node itself.
 */
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const outFile = join(here, '..', 'openapi.json')

function fail(message) {
  console.error(`get-openapi: ${message}`)
  process.exit(1)
}

const org = (process.env.VITE_CONTROL_PLANE_ORG ?? '').trim()
if (!org) fail('missing VITE_CONTROL_PLANE_ORG (run via `dotenvx run --`)')

// 1. Token. Reuse the existing script rather than a second copy of the
// exchange: it prints only the JWT on stdout and its own errors on stderr.
let token
try {
  token = execFileSync(process.execPath, [join(here, 'mint-token.mjs')], {
    stdio: ['ignore', 'pipe', 'inherit'],
    encoding: 'utf8',
  }).trim()
} catch {
  fail('could not mint a token (see the mint-token error above)')
}

// The tenant's serverless PostgREST answers the first request after an idle
// period with a BARE 404 (no PostgREST error body), and a reload fixes it; the
// app's fetch interceptor retries it for the same reason (lib/retry.ts). A 404
// carrying a PostgREST `code` is a real answer and is not retried.
async function getWithRetry(url, headers) {
  const attempts = 5
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { headers })
    if (res.ok || attempt === attempts) return res
    const transient =
      res.status === 408 ||
      res.status === 425 ||
      res.status === 429 ||
      res.status >= 500 ||
      (res.status === 404 && !(await hasPostgrestCode(res.clone())))
    if (!transient) return res
    await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** (attempt - 1)))
  }
}

async function hasPostgrestCode(res) {
  try {
    const body = await res.json()
    return typeof body?.code === 'string' && body.code !== ''
  } catch {
    return false
  }
}

async function describe(res) {
  const body = await res.text().catch(() => '')
  return `${res.status} ${res.statusText} from ${res.url}${body ? `\n${body}` : ''}`
}

// 2. Endpoint.
const tenantUrl = `https://api.semantius.cloud/organization/${encodeURIComponent(org)}`
const tenantRes = await getWithRetry(tenantUrl, { Accept: 'application/json' })
if (!tenantRes.ok) fail(`tenant lookup failed: ${await describe(tenantRes)}`)
const { postgrest_url: postgrestUrl } = await tenantRes.json()
if (!postgrestUrl) fail(`tenant lookup at ${tenantUrl} returned no postgrest_url`)

// 3. Document.
const openapiUrl = `${postgrestUrl.replace(/\/+$/, '')}/openapi.json`
const res = await getWithRetry(openapiUrl, {
  Authorization: `Bearer ${token}`,
  Accept: 'application/json',
})
if (!res.ok) fail(`openapi request failed: ${await describe(res)}`)

let doc
try {
  doc = await res.json()
} catch {
  fail(`response from ${openapiUrl} is not JSON (content-type: ${res.headers.get('content-type')})`)
}

writeFileSync(outFile, `${JSON.stringify(doc, null, 2)}\n`)
const pathCount = Object.keys(doc.paths ?? {}).length
console.log(`get-openapi: saved ${openapiUrl} to openapi.json (${pathCount} paths)`)
