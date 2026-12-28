/**
 * Runtime application configuration.
 *
 * initConfig() is async and must be awaited before the app renders.
 * The control plane is used BY DEFAULT (VITE_CONTROL_PLANE_URL defaults to
 * https://app.semantius.com): tenant config is fetched and merged on top of the
 * VITE_* fallback values. Setting VITE_CONTROL_PLANE_URL to an EXPLICIT empty
 * string opts out (self-hosted): the VITE_* env config is used directly and any
 * blank OAuth endpoints are resolved from VITE_OAUTH_CONFIG (OIDC discovery).
 */

import { runtimeEnv } from './runtimeEnv'
import { currentSecureContextError } from './secureContext'
import { mergeFeatures, parseFeatureList } from './features'
import {
  EMPTY_LOCALE_CONFIG,
  TRANSLATE_MODE_VAR,
  TRANSLATE_URL_VAR,
  defaultTranslateMode,
  resolveLocales,
  resolveTranslateTarget,
  setDeploymentLocales,
  setTranslateTarget,
  type LocaleConfig,
} from '@/i18n'
import {
  BACKEND_TYPE_VALUES,
  parseBackendType,
  parseUiCustomizer,
  resolveUserMenu,
  type BackendType,
  type UiCustomizer,
} from './userMenu'

export interface AppConfig {
  // OAuth
  oauthClientId: string
  oauthAuthEndpoint: string
  oauthTokenEndpoint: string
  oauthScope: string
  oauthUserinfoEndpoint?: string
  oauthLogoutEndpoint?: string
  oauthLogoutRedirect?: string
  // Where /logout sends the browser when there is no IdP logout endpoint.
  // Control plane only: its /sign-out, which shows the platform picker or, for
  // a user with one platform, ends the account session. Must be a top-level
  // navigation, not a fetch: the control-plane session cookie is SameSite=Lax
  // on another site, so a cross-site fetch arrives without it.
  postLogoutUrl?: string
  oauthAudience?: string

  // API
  apiBaseUrl: string
  apiType?: string
  supabaseApiKey?: string

  // Cube.js
  cubeApiUrl?: string

  // Tenant (populated when control plane is used)
  tenantId?: string
  tenantName?: string
  tenantLogo?: string | null

  // Feature flags: VITE_APP_FEATURES, plus the tenant plan's entitlements when
  // the control plane is used (see lib/features.ts).
  features: string[]

  // UI (resolved from VITE_BACKEND_TYPE / VITE_UI_CUSTOMIZER — see lib/userMenu.ts).
  // Required: every AppConfig is built from envFallback(), which seeds both.
  backendType: BackendType
  uiCustomizer: UiCustomizer
  // Languages an operator registered in the same customizer JSON — see
  // src/i18n/localeConfig.ts. Registered with the store by applyUiCustomizer().
  locales: LocaleConfig
}

let _config: AppConfig | null = null
let _configError: string | null = null

/** If initConfig() failed, this holds the error message. */
export function getConfigError(): string | null {
  return _configError
}

// Configure optional PostHog error tracking
export const POSTHOG_KEY = import.meta.env.VITE_POSTHOG_KEY
export const POSTHOG_HOST = import.meta.env.VITE_POSTHOG_HOST || 'https://us.i.posthog.com'

// Every other VITE_ read goes through runtimeEnv(key, buildTimeValue): window.__ENV__
// (Docker) wins when it holds a real value, else the Vite-inlined build-time
// value is used (dev / Vercel / Cloudflare — unchanged). See lib/runtimeEnv.ts.
function envFallback(): AppConfig {
  return {
    oauthClientId: runtimeEnv('VITE_OAUTH_CLIENT_ID', import.meta.env.VITE_OAUTH_CLIENT_ID) ?? '',
    oauthAuthEndpoint: runtimeEnv('VITE_OAUTH_AUTH_ENDPOINT', import.meta.env.VITE_OAUTH_AUTH_ENDPOINT) ?? '',
    oauthTokenEndpoint: runtimeEnv('VITE_OAUTH_TOKEN_ENDPOINT', import.meta.env.VITE_OAUTH_TOKEN_ENDPOINT) ?? '',
    oauthScope: runtimeEnv('VITE_OAUTH_SCOPE', import.meta.env.VITE_OAUTH_SCOPE) || 'openid profile email',
    oauthUserinfoEndpoint: runtimeEnv('VITE_OAUTH_USERINFO_ENDPOINT', import.meta.env.VITE_OAUTH_USERINFO_ENDPOINT) || undefined,
    oauthLogoutEndpoint: runtimeEnv('VITE_OAUTH_LOGOUT_ENDPOINT', import.meta.env.VITE_OAUTH_LOGOUT_ENDPOINT) || undefined,
    oauthLogoutRedirect: runtimeEnv('VITE_OAUTH_LOGOUT_REDIRECT', import.meta.env.VITE_OAUTH_LOGOUT_REDIRECT) || undefined,
    oauthAudience: runtimeEnv('VITE_OAUTH_AUDIENCE', import.meta.env.VITE_OAUTH_AUDIENCE) || undefined,

    apiBaseUrl: runtimeEnv('VITE_API_BASE_URL', import.meta.env.VITE_API_BASE_URL) ?? '',
    apiType: normalizeApiType(runtimeEnv('VITE_API_TYPE', import.meta.env.VITE_API_TYPE)),
    supabaseApiKey: runtimeEnv('VITE_SUPABASE_APIKEY', import.meta.env.VITE_SUPABASE_APIKEY) || undefined,

    cubeApiUrl: runtimeEnv('VITE_CUBE_API_URL', import.meta.env.VITE_CUBE_API_URL) || undefined,

    features: parseFeatureList(runtimeEnv('VITE_APP_FEATURES', import.meta.env.VITE_APP_FEATURES)),

    // Neutral placeholders. initConfig() overwrites all three via
    // applyUiCustomizer() once the tenant slug is known, on every return path.
    backendType: 'cloud',
    uiCustomizer: { user: { menu: [] } },
    locales: EMPTY_LOCALE_CONFIG,
  }
}

/**
 * Extract tenant name from the current URL.
 * When VITE_CONTROL_PLANE_ORG is set, that value is used directly
 * instead of parsing the subdomain from the hostname.
 * e.g. http://test.adenin.com/foo → "test"
 *      http://localhost:1234/bar  → "localhost"
 */
function getTenantName(): string {
  const org = (runtimeEnv('VITE_CONTROL_PLANE_ORG', import.meta.env.VITE_CONTROL_PLANE_ORG) ?? '').trim()
  if (org) return org
  const parts = window.location.hostname.split('.')
  return parts[0]
}

interface TenantResponse {
  id: string
  client_id: string
  name: string
  logo: string | null
  postgrest_url: string
  plan?: {
    entitlements?: string[] | null
  } | null
}


function buildOAuthUrls(slug: string) {
  const CONNECT_BASE = `https://${slug}.semantius.cloud`
  const base = `${CONNECT_BASE}/api/auth/oauth2`
  return {
    oauthAuthEndpoint: `${base}/authorize`,
    oauthTokenEndpoint: `${base}/token`,
    oauthUserinfoEndpoint: `${base}/userinfo`,
    // oauthLogoutEndpoint: `${base}/end-session`,
  }
}

/**
 * Load configuration. Must be awaited before the app renders.
 * When VITE_CONTROL_PLANE_URL is set, fetches tenant config and merges it.
 * On failure, records the error (retrievable via getConfigError()).
 */
export async function initConfig(): Promise<AppConfig> {
  const cfg = await initConfigCore()
  // The user menu is resolved LAST, in a wrapper rather than inside the core:
  // initConfigCore() has seven return paths and the resolution needs the tenant
  // slug, which only the last of them knows. `cfg` is the very object held in
  // `_config`, so mutating it in place is what getConfig() will hand out.
  applyUiCustomizer(cfg)
  return cfg
}

async function initConfigCore(): Promise<AppConfig> {
  _configError = null
  const fallback = envFallback()

  // Capability precheck, before any endpoint is resolved or any login offered.
  // validateConfig() (AuthContext) only asks whether the OAuth *values* are
  // present; this asks whether the browser can actually PERFORM the flow.
  const insecure = currentSecureContextError()
  if (insecure) {
    _configError = insecure
    _config = fallback
    return _config
  }

  // The control plane is opt-OUT, not opt-in. VITE_CONTROL_PLANE_URL is only
  // defaulted when UNSET (undefined); an EXPLICIT empty string ("") is the
  // self-hosted opt-out.
  //
  // NOTE: do NOT key the self-hosted branch off `fallback.apiBaseUrl`. Dev's
  // .env.local sets VITE_API_BASE_URL (Neon) yet must still resolve OAuth via
  // the control plane (its VITE_OAUTH_* values are only fallbacks), so a truthy
  // apiBaseUrl is NOT a valid "self-hosted" signal — using it there sent dev to
  // the test-oidc-server instead of <org>.semantius.cloud.
  const rawControlPlaneUrl = runtimeEnv('VITE_CONTROL_PLANE_URL', import.meta.env.VITE_CONTROL_PLANE_URL)
  const controlPlaneUrl = (rawControlPlaneUrl ?? 'https://app.semantius.com').trim()

  // Self-hosted path: no control plane configured. Trust the VITE_* env config
  // and fill any blank OAuth endpoint from the OIDC discovery document
  // (VITE_OAUTH_CONFIG). A failed discovery records _configError → blocks boot.
  if (!controlPlaneUrl) {
    const rawScope = (runtimeEnv('VITE_OAUTH_SCOPE', import.meta.env.VITE_OAUTH_SCOPE) ?? '').trim()
    await applyOidcDiscovery(fallback, rawScope)
    _config = fallback
    return _config
  }

  if (controlPlaneUrl) {
    const tenantName = getTenantName()
    const url = `https://api.semantius.cloud/organization/${encodeURIComponent(tenantName)}`

    try {
      const res = await fetch(url)
      if (!res.ok) {
        if (res.status === 404 && tenantName === 'www') {
          window.location.replace('https://www.semantius.com')
          _config = fallback
          return _config
        }
        _configError = `Tenant lookup failed: ${res.status} ${res.statusText} (${url})`
        _config = fallback
        return _config
      }

      const contentType = res.headers.get('content-type') ?? ''
      if (!contentType.includes('application/json')) {
        _configError = `Tenant lookup returned unexpected content-type: ${contentType} (${url})`
        _config = fallback
        return _config
      }

      const tenant: TenantResponse = await res.json()

      const missing = (['id', 'name', 'postgrest_url', 'client_id'] as const)
        .filter((k) => !tenant[k])
      if (missing.length > 0) {
        _configError = `Tenant response is missing required fields: ${missing.join(', ')} (${url})`
        _config = fallback
        return _config
      }

      const oauthUrls = buildOAuthUrls(tenant.name)
      const controlPlaneBase = controlPlaneUrl.replace(/\/+$/, '')

      _config = {
        ...fallback,
        ...oauthUrls,
        oauthClientId: tenant.client_id || fallback.oauthClientId,
        oauthScope: 'openid profile email',
        postLogoutUrl: `${controlPlaneBase}/sign-out`,
        apiBaseUrl: tenant.postgrest_url || fallback.apiBaseUrl,
        cubeApiUrl: runtimeEnv('VITE_CUBE_API_URL', import.meta.env.VITE_CUBE_API_URL) || `https://${tenant.name}.semantius.io`,
        oauthAudience: "tenant://" + tenant.id,
        tenantId: tenant.id,
        tenantName: tenant.name,
        tenantLogo: tenant.logo,
        features: mergeFeatures(fallback.features, tenant.plan?.entitlements),
      }

      return _config

    } catch (err) {
      _configError = `Tenant lookup failed: ${err instanceof Error ? err.message : String(err)} (${url})`
      _config = fallback
      return _config
    }
  }

  _config = fallback
  return _config
}

/**
 * OIDC discovery. When VITE_OAUTH_CONFIG (a `.well-known/openid-configuration`
 * URL, absolute or origin-relative) is set, fetch it and fill any OAuth
 * endpoint/scope that was NOT provided explicitly via VITE_OAUTH_*. Explicit
 * env values always win — discovery only supplies the blanks.
 *
 * This replaces the old shell-side discovery in docker/gen-config.sh (curl+jq at
 * container start): the container now passes plain env vars and the app resolves
 * endpoints uniformly across dev / Vercel / Cloudflare / Docker. IdPs serve the
 * discovery document with permissive CORS, so a browser fetch is fine.
 *
 * A failed fetch records _configError; main.tsx turns any config error into a
 * blocking boot screen, so a broken VITE_OAUTH_CONFIG never silently degrades.
 */
async function applyOidcDiscovery(cfg: AppConfig, rawScope: string): Promise<void> {
  const raw = (runtimeEnv('VITE_OAUTH_CONFIG', import.meta.env.VITE_OAUTH_CONFIG) ?? '').trim()
  if (!raw) return

  // VITE_OAUTH_CONFIG may be RELATIVE ("/.well-known/openid-configuration"):
  // the self-hosted stack serves the discovery document from its own origin
  // root on every host it fronts, so a relative value is what lets one
  // deployment answer on any domain. Resolving it here is LOAD-BEARING, not
  // cosmetic: apiClient.ts wraps globalThis.fetch and treats every URL that
  // starts with "/" as an API call — it would prefix VITE_API_BASE_URL onto
  // the path AND consult getConfig(), which throws while initConfig() is
  // still running (this function is part of initConfig()). An absolute URL
  // passes the interceptor untouched; new URL() leaves an already-absolute
  // value exactly as it was.
  let url: string
  try {
    url = new URL(raw, window.location.origin).toString()
  } catch {
    _configError = `OIDC discovery failed: VITE_OAUTH_CONFIG is not a valid URL (${raw})`
    return
  }

  let doc: {
    authorization_endpoint?: string
    token_endpoint?: string
    userinfo_endpoint?: string
    end_session_endpoint?: string
    scopes_supported?: string[] | string
  }
  try {
    const res = await fetch(url)
    if (!res.ok) {
      _configError = `OIDC discovery failed: ${res.status} ${res.statusText} (${url})`
      return
    }
    doc = await res.json()
  } catch (err) {
    _configError = `OIDC discovery failed: ${err instanceof Error ? err.message : String(err)} (${url})`
    return
  }

  // Fill only the blanks — an explicit VITE_OAUTH_* value already in cfg wins.
  if (!cfg.oauthAuthEndpoint) cfg.oauthAuthEndpoint = doc.authorization_endpoint ?? ''
  if (!cfg.oauthTokenEndpoint) cfg.oauthTokenEndpoint = doc.token_endpoint ?? ''
  // userinfo_endpoint is deliberately NOT taken from the document. An issuer
  // advertises it for tokens issued to ITSELF, and ours are issued for the API:
  // Entra ID advertises Microsoft Graph's endpoint, which answers
  // `401 InvalidAuthenticationToken — Invalid audience` for a token minted for
  // anything else, and one token cannot span two resources. The claims we want
  // are in the id token and in /rpc/get_userinfo anyway — Microsoft's own
  // documentation says the id token is a superset of what the call returns.
  // Set VITE_OAUTH_USERINFO_ENDPOINT explicitly for an issuer whose endpoint
  // does accept the API's token; then it is used, and its failure stays
  // cosmetic (see AuthContext).
  if (!cfg.oauthLogoutEndpoint) cfg.oauthLogoutEndpoint = doc.end_session_endpoint || undefined
  if (!rawScope) cfg.oauthScope = deriveScope(doc.scopes_supported)
}

/**
 * Resolve the configurable user menu from VITE_BACKEND_TYPE / VITE_UI_CUSTOMIZER
 * and store it on the config. Runs once at init, AFTER the tenant fetch, so the
 * `{orgid}` placeholder is substituted here and the stored URLs are concrete.
 *
 * A bad backend type or an unparseable customizer records _configError, which
 * main.tsx turns into a blocking boot screen — the same convention a broken
 * VITE_OAUTH_CONFIG follows. It never CLOBBERS an existing error, though: a
 * tenant-lookup or OIDC-discovery failure is the more useful thing to report.
 */
function applyUiCustomizer(cfg: AppConfig): void {
  const rawBackendType = runtimeEnv('VITE_BACKEND_TYPE', import.meta.env.VITE_BACKEND_TYPE)
  const rawCustomizer = runtimeEnv('VITE_UI_CUSTOMIZER', import.meta.env.VITE_UI_CUSTOMIZER)

  const backendType = parseBackendType(rawBackendType)
  if (!backendType) {
    recordConfigError(`Invalid VITE_BACKEND_TYPE: "${rawBackendType}". Valid values are: ${BACKEND_TYPE_VALUES}.`)
    return
  }
  cfg.backendType = backendType

  // ONE parse for the two things the customizer now configures. The menu needs
  // it only under `custom`; the locale registration needs it always, which is
  // why parsing moved out of resolveUserMenu.
  const parsed = parseUiCustomizer(rawCustomizer)
  if ('error' in parsed) {
    recordConfigError(parsed.error)
    return
  }

  // On the cloud path cfg.tenantName is the org slug; on the self-hosted path
  // (and on any early return) it is undefined, so `{orgid}` collapses to an
  // empty string rather than leaking the literal placeholder into a URL.
  const resolved = resolveUserMenu(backendType, parsed.value, cfg.tenantName)
  if ('error' in resolved) {
    recordConfigError(resolved.error)
    return
  }
  cfg.uiCustomizer = { user: { menu: resolved.menu } }

  const locales = resolveLocales(parsed.value)
  if ('error' in locales) {
    recordConfigError(locales.error)
    return
  }
  cfg.locales = locales.locales
  // Push rather than pull: `src/i18n` must not import `lib/config`, or the
  // locale resolution could not run before initConfig() — which is exactly what
  // the first boot pass does so BootFailure is translated. main.tsx's second
  // activateLocale() pass is what picks this up.
  setDeploymentLocales(locales.locales)

  // The translate target, pushed in the same way (src/i18n/translateTarget.ts).
  // Unset, the mode follows the server: `dev` under Vite's dev server, `off`
  // in every build — `pnpm dev` translates and discovers with nothing
  // configured, and a deployment is silent until an operator says otherwise.
  const target = resolveTranslateTarget(
    runtimeEnv(TRANSLATE_MODE_VAR, import.meta.env.VITE_TRANSLATE_MODE),
    runtimeEnv(TRANSLATE_URL_VAR, import.meta.env.VITE_TRANSLATE_API_URL),
    typeof window === 'undefined' ? undefined : window.location.origin,
    defaultTranslateMode(import.meta.env.DEV),
  )
  if ('error' in target) {
    recordConfigError(target.error)
    return
  }
  setTranslateTarget(target.target)
}

/** Record `message` only if nothing earlier already failed (first error wins). */
function recordConfigError(message: string): void {
  if (_configError === null) _configError = message
}

/** Mirror the old gen-config.sh scope logic: prefer the standard trio when the
 *  IdP advertises `openid`, else the advertised scopes, else the standard trio. */
function deriveScope(scopesSupported: string[] | string | undefined): string {
  const scopes = Array.isArray(scopesSupported)
    ? scopesSupported
    : typeof scopesSupported === 'string'
      ? scopesSupported.split(/\s+/).filter(Boolean)
      : []
  if (scopes.includes('openid')) return 'openid profile email'
  if (scopes.length > 0) return scopes.join(' ')
  return 'openid profile email'
}

/** Get the current config. Throws if initConfig() has not been awaited. */
export function getConfig(): AppConfig {
  if (!_config) {
    throw new Error('App config not initialized — await initConfig() before rendering')
  }
  //console.log('Using app config:', _config)
  return _config
}

/**
 * The current config, or `null` while initConfig() is still running.
 *
 * For the callers that must never explode pre-init. The fetch interceptor in
 * apiClient.ts is the one that matters: it runs on EVERY fetch — including the
 * OIDC discovery fetch initConfig() itself makes — so it cannot use the
 * throwing accessor above without turning a boot-time fetch into a boot
 * failure.
 */
export function tryGetConfig(): AppConfig | null {
  return _config
}

function normalizeApiType(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim() !== '') {
    return value.toLowerCase()
  }
  return undefined
}
