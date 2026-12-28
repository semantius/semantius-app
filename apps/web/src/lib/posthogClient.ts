import posthog, { type CaptureLogOptions, type PostHog } from 'posthog-js'
// The SDK normally downloads these from PostHog's CDN when a feature is on.
// Bundled instead, because remote scripts are disabled below.
import 'posthog-js/dist/web-vitals-with-attribution'
import 'posthog-js/dist/logs'
import 'posthog-js/dist/metrics'
import 'posthog-js/dist/network-metrics'
import 'posthog-js/dist/tracing-headers'
import { POSTHOG_HOST, POSTHOG_KEY, tryGetConfig } from './config'

/**
 * The PostHog provider. Import it only through `analytics.ts`, which keeps it out
 * of a build without `VITE_POSTHOG_KEY`.
 *
 * What it collects is decided here and not in the PostHog project settings: the
 * app shows customers' records, and a dashboard toggle must not start sending
 * them. Hence no remote configuration and no remote scripts.
 */

export function trackEvent(name: string, properties?: Record<string, unknown>): void {
  posthog.capture(name, properties)
}

export function captureError(error: unknown): void {
  posthog.captureException(error)
}

/**
 * Only the data API gets the `traceparent` header. A host whose CORS policy does
 * not list the header fails EVERY request that carries it; the data API accepts
 * it, the Cube API and the platform host do not.
 */
function traceTargets(): string[] {
  const apiBaseUrl = tryGetConfig()?.apiBaseUrl
  return apiBaseUrl ? [new URL(apiBaseUrl, window.location.origin).origin] : []
}

/**
 * Remove customer data from every string that is sent, at any depth:
 *
 *   - the query string and hash of every URL: the OAuth callback carries `code`
 *     and `state` there, an API request its filter values;
 *   - the `details` of a database error, which quotes the row: `Key
 *     (email)=(jane@example.com) already exists.`
 */
function redact<T>(value: T): T {
  if (typeof value === 'string') {
    return value
      .replace(/(https?:\/\/[^\s"'<>?#\\]+)[?#][^\s"'<>\\]*/gi, '$1')
      .replace(/("details?":\s*)"(?:[^"\\]|\\.)*"/g, '$1"[removed]"') as T
  }
  if (Array.isArray(value)) return value.map(redact) as T
  // Plain objects only: an event also holds a Date (`timestamp`).
  if (typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, redact(entry)])) as T
  }
  return value
}

/** Warnings and errors only, redacted. `null` drops the record. */
function redactLog(record: CaptureLogOptions): CaptureLogOptions | null {
  if (record.level !== 'warn' && record.level !== 'error') return null
  return {
    ...redact(record),
    attributes: {
      ...redact(record.attributes),
      // The SDK adds the full page URL after this hook, unless it is set here.
      'url.full': window.location.origin + window.location.pathname,
    },
  }
}

posthog.init(POSTHOG_KEY, {
  api_host: POSTHOG_HOST,
  advanced_disable_flags: true,
  disable_external_dependency_loading: true,

  // Usage: only what `trackEvent()` names. Automatic clicks and pageviews say
  // nothing about an admin app whose pages come from metadata.
  autocapture: false,
  capture_pageview: false,
  capture_pageleave: false,
  disable_session_recording: true,

  // Web vitals and request timings (method, host, path without ids, status).
  capture_performance: { web_vitals: true, network_timing: false },
  metrics: { serviceName: 'semantius-app', network: true },

  // Console errors are not exceptions as well: they include a rejected save or
  // delete, and they arrive as logs.
  capture_exceptions: {
    capture_unhandled_errors: true,
    capture_unhandled_rejections: true,
    capture_console_errors: false,
  },
  logs: { serviceName: 'semantius-app', beforeSend: redactLog },
  trace_propagation_targets: traceTargets(),

  before_send: redact,
})

// Console capture, started by hand. `logs.captureConsoleLogs: true` always
// downloads logs.js first, bundled or not, and with remote scripts disabled that
// fails and no log is ever sent. This is the call the SDK makes once it has it.
declare global {
  interface Window {
    __PosthogExtensions__?: { logs?: { initializeLogs(client: PostHog): unknown } }
  }
}
window.__PosthogExtensions__?.logs?.initializeLogs(posthog)
