import { withRetry } from '../lib/retry'

/**
 * The suite is written against the Northwind sample module (`nwind`) on the
 * test tenant. When the tenant has lost it, the tests that read Northwind fail
 * one by one, and the temptation is to re-point them at whatever the tenant
 * still has — which is how three of them once came to test schemas they had
 * built themselves. The run stops here instead, once, before any test, with
 * what has to happen.
 *
 * Only a SUCCESSFUL, EMPTY answer means the module is missing. The tenant's
 * serverless PostgREST answers its first request after an idle period with a
 * bare 404, so a failed answer is retried with the app's own loop, and one that
 * stays failed is reported as an unreachable tenant — never as a reset.
 */
export async function requireNwind(org: string, token: string): Promise<void> {
  // The lookup `initConfig()` makes on the control-plane path; that function
  // needs a browser, and globalSetup runs in node.
  const lookup = `https://api.semantius.cloud/organization/${encodeURIComponent(org)}`
  const tenantRes = await withRetry(() => fetch(lookup))
  if (!tenantRes.ok) {
    throw new Error(`Vitest globalSetup: tenant lookup failed: ${tenantRes.status} ${tenantRes.statusText} (${lookup})`)
  }
  const { postgrest_url: base } = (await tenantRes.json()) as { postgrest_url?: string }
  if (!base) throw new Error(`Vitest globalSetup: tenant lookup returned no postgrest_url (${lookup})`)

  const url = `${base.replace(/\/+$/, '')}/modules?module_slug=eq.nwind&select=id`
  const res = await withRetry(
    () => fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } }),
    { retryNotFound: true },
  )
  if (!res.ok) {
    throw new Error(
      `Vitest globalSetup: could not check the "${org}" tenant for the nwind module: ` +
        `${res.status} ${res.statusText} (${url}). The tenant did not answer; that is not a missing module.`,
    )
  }

  const rows = (await res.json()) as unknown[]
  if (rows.length === 0) {
    throw new Error(
      `The test database needs to be reset: the "${org}" tenant has no Northwind module (nwind), ` +
        'which the suite is written against. Reset the tenant, then run the tests again. ' +
        'Do not re-point the tests at other tables.',
    )
  }
}
