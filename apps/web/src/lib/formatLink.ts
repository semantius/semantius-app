/**
 * Safe hrefs for catalog `email` / `idn-email` / `url` / `uri` / `iri` values.
 *
 * The grid and the form both render those formats as a real `<a>` around the
 * text (underline on hover, new tab / mailto). `URL.canParse` also accepts
 * `javascript:` and `data:`, which must never become an href the user can click.
 */

const LINKABLE_URL_PROTOCOLS = new Set(['http:', 'https:', 'ftp:'])

export function hrefForUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || value === '') return undefined
  if (!URL.canParse(value)) return undefined
  return LINKABLE_URL_PROTOCOLS.has(new URL(value).protocol) ? value : undefined
}

export function hrefForEmail(value: unknown): string | undefined {
  if (typeof value !== 'string' || value === '') return undefined
  const trimmed = value.trim()
  if (trimmed === '') return undefined
  let address = trimmed
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
    if (!trimmed.toLowerCase().startsWith('mailto:')) return undefined
    address = trimmed.slice('mailto:'.length)
  }
  // Spaces, newlines or angle brackets would break the href or inject headers.
  if (/[\s<>]/.test(address)) return undefined
  if (!address.includes('@')) return undefined
  return `mailto:${address}`
}

export function hrefForFormat(format: string | undefined, value: unknown): string | undefined {
  if (format === 'email' || format === 'idn-email') return hrefForEmail(value)
  // `url` is the catalog format with an http/https/ftp scheme. Northwind
  // customers.url is catalog `uri`; `iri` is the same for Unicode. Both are
  // only linked when the value itself is a linkable http/https/ftp URL —
  // `javascript:` and `data:` stay text.
  if (format === 'url' || format === 'uri' || format === 'iri') return hrefForUrl(value)
  return undefined
}
