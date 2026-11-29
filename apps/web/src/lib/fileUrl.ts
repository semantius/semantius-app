import { callRpc, getApiConfig } from './apiClient'
import { getConfig } from './config'
import { runtimeEnv } from './runtimeEnv'
import { hasPendingContent, parseFileMeta, type FileMeta } from './fileMeta'

export interface FileDownloadTarget {
  entity: string
  id: string
  field: string
}

/**
 * The three keys `get_file_url` needs. A persisted file value carries them;
 * a just-chosen file (write-only `content`, no storage id) does not.
 */
export function fileDownloadTarget(meta: FileMeta | undefined): FileDownloadTarget | undefined {
  if (!meta) return undefined
  const entity = typeof meta.entity === 'string' ? meta.entity.trim() : ''
  const field = typeof meta.field === 'string' ? meta.field.trim() : ''
  const id = meta.id == null ? '' : String(meta.id).trim()
  if (!entity || !field || !id) return undefined
  return { entity, id, field }
}

/**
 * A catalog `file` value is downloadable only while it is still the saved
 * file: same storage identity as `previous`, and no write-only `content` of a
 * replacement that has not been posted yet.
 */
export function savedFileDownloadMeta(current: unknown, previous: unknown): FileMeta | undefined {
  const currentMeta = parseFileMeta(current)
  if (hasPendingContent(currentMeta)) return undefined
  const currentTarget = fileDownloadTarget(currentMeta)
  const previousTarget = fileDownloadTarget(parseFileMeta(previous))
  if (!currentTarget || !previousTarget) return undefined
  if (
    currentTarget.entity !== previousTarget.entity
    || currentTarget.id !== previousTarget.id
    || currentTarget.field !== previousTarget.field
  ) {
    return undefined
  }
  return currentMeta
}

export type FileUrlHost =
  | { cloud: true; tenantName: string }
  | { cloud: false; apiBaseUrl: string }

/**
 * Turn the relative signed path `get_file_url` returns into an absolute URL.
 *
 * Cloud (a non-empty control plane, defaulting to `https://app.semantius.com`)
 * serves files at `https://<slug>.semantius.cloud/files`. Self-hosted prefixes
 * the same path with the PostgREST API base.
 */
export function prefixSignedFileUrl(relativePath: string, host: FileUrlHost): string {
  const path = relativePath.startsWith('/') ? relativePath : `/${relativePath}`
  if (host.cloud) {
    return `https://${host.tenantName}.semantius.cloud/files${path}`
  }
  return `${host.apiBaseUrl.replace(/\/+$/, '')}${path}`
}

/** The host `prefixSignedFileUrl` should use for this deployment. */
export function fileUrlHostFromConfig(): FileUrlHost {
  const raw = runtimeEnv('VITE_CONTROL_PLANE_URL', import.meta.env.VITE_CONTROL_PLANE_URL)
  const controlPlane = (raw ?? 'https://app.semantius.com').trim()
  if (controlPlane) {
    return { cloud: true, tenantName: getConfig().tenantName ?? '' }
  }
  return { cloud: false, apiBaseUrl: getApiConfig().baseUrl }
}

function parseSignedFilePath(result: unknown): string | undefined {
  if (typeof result === 'string' && result.trim()) return result.trim()
  if (Array.isArray(result) && result.length === 1) return parseSignedFilePath(result[0])
  if (result && typeof result === 'object' && !Array.isArray(result)) {
    const url = (result as { url?: unknown }).url
    if (typeof url === 'string' && url.trim()) return url.trim()
  }
  return undefined
}

/**
 * Ask for a fresh signed download URL. The links expire, so this is called on
 * every click rather than cached on the control.
 */
export async function requestFileDownloadUrl(
  target: FileDownloadTarget,
  token: string,
): Promise<string> {
  const result = await callRpc<unknown>(
    'get_file_url',
    { entity: target.entity, id: target.id, field: target.field },
    token,
  )
  const relative = parseSignedFilePath(result)
  if (!relative) {
    throw new Error('The file URL was missing from the response')
  }
  return prefixSignedFileUrl(relative, fileUrlHostFromConfig())
}

function clickDownloadLink(href: string, fileName: string) {
  const a = document.createElement('a')
  a.href = href
  a.download = fileName || 'download'
  a.rel = 'noopener'
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  a.remove()
}

function downloadViaHiddenIframe(url: string) {
  const iframe = document.createElement('iframe')
  iframe.setAttribute('hidden', '')
  iframe.setAttribute('aria-hidden', 'true')
  iframe.src = url
  document.body.appendChild(iframe)
  window.setTimeout(() => iframe.remove(), 60_000)
}

/**
 * Start a same-tab download of a signed file URL.
 *
 * Self-hosted files are same-origin (or CORS-enabled) so we fetch a blob and
 * click a download link. Cloud files live on `<tenant>.semantius.cloud` with
 * no CORS, so a blob fetch would hang and then fail — that is the pause
 * before Save As. Cloud goes straight to a hidden iframe.
 */
export async function downloadSignedFile(url: string, fileName: string): Promise<void> {
  if (fileUrlHostFromConfig().cloud) {
    downloadViaHiddenIframe(url)
    return
  }
  try {
    const response = await fetch(url)
    if (!response.ok) throw new Error('The file could not be downloaded')
    const blob = await response.blob()
    const objectUrl = URL.createObjectURL(blob)
    try {
      clickDownloadLink(objectUrl, fileName)
    } finally {
      URL.revokeObjectURL(objectUrl)
    }
  } catch {
    downloadViaHiddenIframe(url)
  }
}
