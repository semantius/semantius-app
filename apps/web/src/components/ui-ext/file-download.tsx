import { useState, type MouseEvent } from 'react'
import { Download } from 'lucide-react'
import { useAuth } from '@/hooks/useAuth'
import { useT } from '@/i18n'
import { cn } from '@/lib/utils'
import { buttonVariants } from '@/components/ui/button'
import { inputGroupIconButtonClassName } from '@/lib/utils-ext'
import { fileMetaName, type FileMeta } from '@/lib/fileMeta'
import { fileDownloadTarget, requestFileDownloadUrl, downloadSignedFile } from '@/lib/fileUrl'

/**
 * Download control for a persisted catalog `file` value.
 *
 * The signed URL expires, so every click asks `get_file_url` for a new one
 * rather than storing an href on the control. The file is then pulled as a
 * blob (or a hidden iframe if the files host blocks CORS) so the click never
 * opens a blank tab.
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
        buttonVariants({ variant: 'ghost' }),
        inputGroupIconButtonClassName,
        'shrink-0 text-muted-foreground hover:text-foreground',
        className,
      )}
    >
      <Download aria-hidden="true" />
    </button>
  )
}
