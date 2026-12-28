import type { RootOptions } from 'react-dom/client'
import { POSTHOG_KEY } from './config'

/**
 * Optional tracking and monitoring: the functions the app calls, and which
 * provider receives them. A provider's settings, SDK and workarounds live in its
 * own file, which exports the functions of `AnalyticsProvider`.
 */
export interface AnalyticsProvider {
  trackEvent(name: string, properties?: Record<string, unknown>): void
  captureError(error: unknown): void
}

/**
 * The provider, or `undefined` when the build has none, which is the default.
 * The bundler then drops the import, and the build contains no provider code.
 */
const loadProvider: (() => Promise<AnalyticsProvider>) | undefined = POSTHOG_KEY
  ? () => import('./posthogClient')
  : undefined

let provider: Promise<AnalyticsProvider> | undefined

/** Load the provider once and hand it over. A blocked download must never affect the app. */
function withProvider(use: (provider: AnalyticsProvider) => void): void {
  if (!loadProvider) return
  provider ??= loadProvider()
  provider.then(use).catch((err: unknown) => console.warn('[analytics] The provider did not load', err))
}

/** Record a usage event. Do not put record data in the properties. */
export function trackEvent(name: string, properties?: Record<string, unknown>): void {
  withProvider((p) => p.trackEvent(name, properties))
}

/** Report an error the app caught. Uncaught ones are collected without this. */
export function captureError(error: unknown): void {
  withProvider((p) => p.captureError(error))
}

/**
 * Load the provider, which starts whatever it collects by itself. Call it after
 * `initConfig()`: a provider may need the API's address.
 */
export function startMonitoring(): void {
  withProvider(() => {})
}

/**
 * For `createRoot()`: an error a React error boundary caught never reaches
 * `window.onerror`, so it is reported from here. Empty without a provider, which
 * leaves React's own console output as it is.
 */
export const rootErrorOptions: RootOptions = loadProvider
  ? {
      onCaughtError(error, info) {
        console.error(error, info.componentStack)
        captureError(error)
      },
    }
  : {}
