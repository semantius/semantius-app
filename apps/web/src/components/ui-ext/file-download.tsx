import { useState, type MouseEvent } from 'react'
import { Download } from 'lucide-react'
import { useAuth } from '@/hooks/useAuth'
import { useT } from '@/i18n'
import { cn } from '@/lib/utils'
import type { FileMeta } from '@/lib/fileMeta'
import { fileDownloadTarget, requestFileDownloadUrl } from '@/lib/fileUrl'

/**
 * Download control for a persisted catalog `file` value.
 *
 * The signed URL expires, so every click asks `get_file_url` for a new one
 * rather than storing an href on the control.
 */
export function FileDownloadButton({
  meta,
  className,
}: {
  meta: FileMeta
  className?: string
}) {
  const t = useT()
  const { token } = useAuth()
  const [busy, setBusy] = useState(false)
  const target = fileDownloadTarget(meta)
  if (!target) return null
  const download = target

  async function handleClick(event: MouseEvent<HTMLButtonElement>) {
    event.preventDefault()
    event.stopPropagation()
    if (!token || busy) return
    // Open while we still have the user gesture; the signed URL only exists
    // after get_file_url returns, and a target=_blank click after that await
    // is treated as a popup and blocked.
    const popup = window.open('about:blank', '_blank')
    setBusy(true)
    try {
      const url = await requestFileDownloadUrl(download, token)
      if (popup) {
        popup.location.replace(url)
      } else {
        window.location.assign(url)
      }
    } catch {
      popup?.close()
    } finally {
      setBusy(false)
    }
  }

  return (
    <button
      type="button"
      aria-label={t('Download the file')}
      disabled={busy || !token}
      onClick={handleClick}
      className={cn(
        'flex size-6 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring disabled:opacity-50',
        className,
      )}
    >
      <Download className="size-3 h-3 w-3" aria-hidden="true" />
    </button>
  )
}
