import { useState, type MouseEvent } from 'react'
import { Download, Loader2 } from 'lucide-react'
import { useAuth } from '@/hooks/useAuth'
import { useT } from '@/i18n'
import { cn } from '@/lib/utils'
import { buttonVariants } from '@/components/ui/button'
import { fileMetaName, type FileMeta } from '@/lib/fileMeta'
import { fileDownloadTarget, requestFileDownloadUrl, downloadSignedFile } from '@/lib/fileUrl'

/**
 * Download control for a persisted catalog `file` value.
 *
 * The signed URL expires, so every click asks `get_file_url` for a new one
 * rather than storing an href on the control. While that request is in
 * flight the download glyph is replaced by a spinner — the wait is otherwise
 * silent. Same 24px target and 16px glyph as the file field's upload button.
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
  const fileName = fileMetaName(meta)

  async function handleClick(event: MouseEvent<HTMLButtonElement>) {
    event.preventDefault()
    event.stopPropagation()
    if (!token || busy) return
    setBusy(true)
    try {
      const url = await requestFileDownloadUrl(download, token)
      await downloadSignedFile(url, fileName)
    } catch {
      // The signed URL is minted on click and can fail (no such file, no
      // permission). The spinner still stops; the click must not throw.
    } finally {
      setBusy(false)
    }
  }

  return (
    <button
      type="button"
      aria-label={t('Download the file')}
      aria-busy={busy || undefined}
      disabled={!token}
      onClick={handleClick}
      className={cn(
        buttonVariants({ variant: 'ghost' }),
        // Match FileInput's InputGroupButton size="icon-xs": 24px box, 16px
        // glyph (Button default size-4). Do not use Button size="icon-xs":
        // that forces a 12px glyph, smaller than the upload icon inside.
        'size-6 shrink-0 rounded-xl p-0 text-muted-foreground hover:text-foreground',
        busy && 'pointer-events-none',
        className,
      )}
    >
      {busy
        ? <Loader2 aria-hidden="true" className="size-4 animate-spin" />
        : <Download aria-hidden="true" className="size-4" />}
    </button>
  )
}
