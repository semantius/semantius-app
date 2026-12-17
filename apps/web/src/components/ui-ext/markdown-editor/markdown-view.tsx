import { useContext, type MouseEvent, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import Markdown, { defaultUrlTransform } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { AuthContext } from '@/contexts/AuthContext'
import { useMarkdownAttachments } from '@/components/form/MarkdownAttachmentsContext'
import { parseAttachmentHref } from '@/components/form/markdownAttachments'
import { downloadSignedFile, requestFileDownloadUrl } from '@/lib/fileUrl'
import { cn } from '@/lib/utils'
import { useT } from '@/i18n'

/** Signed `get_file_url` links live about an hour on this tenant; stay under that. */
const FILE_URL_STALE_MS = 45 * 60 * 1000

export interface MarkdownViewProps {
  value: string
  labelledBy?: string
  describedBy?: string
  className?: string
  resolveAttachment?: (href: string) => string | Promise<string | null> | null
}

function urlTransform(url: string): string {
  if (url.startsWith('attachment:')) return url
  return defaultUrlTransform(url)
}

function useResolvedAttachment(href: string | undefined): string | undefined {
  const parsed = parseAttachmentHref(href)
  const attachments = useMarkdownAttachments()
  const auth = useContext(AuthContext)
  const pendingUrl =
    parsed?.kind === 'pending'
      ? attachments.pending.find((item) => item.id === parsed.id)?.previewUrl
      : undefined

  const query = useQuery({
    queryKey: ['get_file_url', parsed?.kind === 'saved' ? parsed.entity : null, parsed?.kind === 'saved' ? parsed.id : null, parsed?.kind === 'saved' ? parsed.field : null],
    queryFn: () => {
      if (!parsed || parsed.kind !== 'saved' || !auth?.token) {
        throw new Error('The file URL was missing from the response')
      }
      return requestFileDownloadUrl(
        { entity: parsed.entity, id: parsed.id, field: parsed.field },
        auth.token,
      )
    },
    enabled: parsed?.kind === 'saved' && !!auth?.token,
    staleTime: FILE_URL_STALE_MS,
    gcTime: FILE_URL_STALE_MS,
  })

  if (!href) return undefined
  if (!parsed) return href
  if (parsed.kind === 'pending') return pendingUrl
  return query.data
}

function AttachmentImage({ src, alt }: { src?: string; alt?: string }) {
  const url = useResolvedAttachment(src)
  if (!url) {
    return <span className="text-muted-foreground">{alt || src}</span>
  }
  return <img src={url} alt={alt ?? ''} className="max-h-[32rem] max-w-full rounded-md" />
}

const markdownLinkClass = 'text-primary underline underline-offset-2'

function MarkdownAnchor({
  href,
  children,
  download,
  onClick,
}: {
  href?: string
  children?: ReactNode
  download?: string
  onClick?: (event: MouseEvent<HTMLAnchorElement>) => void
}) {
  return (
    <a
      href={href}
      download={download}
      onClick={onClick}
      target="_blank"
      rel="noopener noreferrer"
      className={markdownLinkClass}
    >
      {children}
    </a>
  )
}

function AttachmentLink({ href, children }: { href?: string; children?: ReactNode }) {
  const attachments = useMarkdownAttachments()
  const auth = useContext(AuthContext)
  const parsed = parseAttachmentHref(href)
  const pending = parsed?.kind === 'pending'
    ? attachments.pending.find((item) => item.id === parsed.id)
    : undefined
  const name = pending?.name
    || (typeof children === 'string' ? children : Array.isArray(children) ? children.join('') : '')
    || 'download'

  async function onClick(event: MouseEvent<HTMLAnchorElement>) {
    if (!parsed || parsed.kind !== 'saved') return
    event.preventDefault()
    if (!auth?.token) return
    try {
      const url = await requestFileDownloadUrl(
        { entity: parsed.entity, id: parsed.id, field: parsed.field },
        auth.token,
      )
      await downloadSignedFile(url, name)
    } catch {
      // The signed URL can fail (no such file, no permission). The click must not throw.
    }
  }

  if (parsed?.kind === 'pending') {
    return (
      <MarkdownAnchor href={pending?.previewUrl} download={pending?.name}>
        {children}
      </MarkdownAnchor>
    )
  }
  if (parsed?.kind === 'saved') {
    return (
      <MarkdownAnchor href={href} onClick={onClick}>
        {children}
      </MarkdownAnchor>
    )
  }
  return <MarkdownAnchor href={href}>{children}</MarkdownAnchor>
}

function MarkdownImg({ src, alt, resolveAttachment }: { src?: string; alt?: string; resolveAttachment?: MarkdownViewProps['resolveAttachment'] }) {
  const t = useT()
  if (resolveAttachment && src?.startsWith('attachment:')) {
    return <ResolvedPropImage src={src} alt={alt} resolveAttachment={resolveAttachment} />
  }
  if (src?.startsWith('attachment:')) {
    return <AttachmentImage src={src} alt={alt ?? t('Attached image')} />
  }
  return <img src={src} alt={alt ?? ''} className="max-h-[32rem] max-w-full rounded-md" />
}

function ResolvedPropImage({
  src,
  alt,
  resolveAttachment,
}: {
  src: string
  alt?: string
  resolveAttachment: NonNullable<MarkdownViewProps['resolveAttachment']>
}) {
  const result = resolveAttachment(src)
  if (typeof result === 'string') {
    return <img src={result} alt={alt ?? ''} className="max-h-[32rem] max-w-full rounded-md" />
  }
  return <AsyncPropImage src={src} alt={alt} resolveAttachment={resolveAttachment} />
}

function AsyncPropImage({
  src,
  alt,
  resolveAttachment,
}: {
  src: string
  alt?: string
  resolveAttachment: NonNullable<MarkdownViewProps['resolveAttachment']>
}) {
  const query = useQuery({
    queryKey: ['markdown-resolve-attachment', src],
    queryFn: async () => (await resolveAttachment(src)) ?? '',
    staleTime: FILE_URL_STALE_MS,
  })
  if (!query.data) return <span className="text-muted-foreground">{alt || src}</span>
  return <img src={query.data} alt={alt ?? ''} className="max-h-[32rem] max-w-full rounded-md" />
}

function ResolvedPropLink({
  href,
  children,
  resolveAttachment,
}: {
  href: string
  children?: ReactNode
  resolveAttachment: NonNullable<MarkdownViewProps['resolveAttachment']>
}) {
  const result = resolveAttachment(href)
  if (typeof result === 'string') {
    return <MarkdownAnchor href={result}>{children}</MarkdownAnchor>
  }
  if (result == null) {
    return <MarkdownAnchor href={href}>{children}</MarkdownAnchor>
  }
  return (
    <MarkdownAnchor
      href={href}
      onClick={(event) => {
        event.preventDefault()
        void result.then((url) => {
          if (url) window.open(url, '_blank', 'noopener,noreferrer')
        })
      }}
    >
      {children}
    </MarkdownAnchor>
  )
}

export function MarkdownView({
  value,
  labelledBy,
  describedBy,
  className,
  resolveAttachment,
}: MarkdownViewProps) {
  const t = useT()
  return (
    <div
      data-slot="markdown-view"
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      // Match ui/input and ui/textarea so rendered markdown is the same size as
      // other field values, not the smaller text-sm of labels.
      className={cn('max-w-none text-base leading-relaxed text-foreground md:text-sm', className)}
    >
      <Markdown
        remarkPlugins={[remarkGfm]}
        urlTransform={urlTransform}
        components={{
          h1: ({ children }) => <h1 className="mt-4 mb-2 text-2xl font-semibold first:mt-0">{children}</h1>,
          h2: ({ children }) => <h2 className="mt-4 mb-2 text-xl font-semibold first:mt-0">{children}</h2>,
          h3: ({ children }) => <h3 className="mt-3 mb-1.5 text-lg font-semibold first:mt-0">{children}</h3>,
          h4: ({ children }) => <h4 className="mt-3 mb-1 text-base font-semibold first:mt-0">{children}</h4>,
          h5: ({ children }) => <h5 className="mt-2 mb-1 text-sm font-semibold first:mt-0">{children}</h5>,
          h6: ({ children }) => <h6 className="mt-2 mb-1 text-sm font-medium first:mt-0">{children}</h6>,
          p: ({ children }) => <p className="my-2 leading-relaxed">{children}</p>,
          a: ({ href, children }) => {
            if (href?.startsWith('attachment:')) {
              if (resolveAttachment) {
                return (
                  <ResolvedPropLink href={href} resolveAttachment={resolveAttachment}>
                    {children}
                  </ResolvedPropLink>
                )
              }
              return <AttachmentLink href={href}>{children}</AttachmentLink>
            }
            return <MarkdownAnchor href={href}>{children}</MarkdownAnchor>
          },
          ul: ({ className: listClass, children }) => (
            <ul
              className={cn(
                listClass?.includes('contains-task-list') ? 'my-2 list-none pl-0' : 'my-2 list-disc pl-6',
                listClass,
              )}
            >
              {children}
            </ul>
          ),
          ol: ({ children }) => <ol className="my-2 list-decimal pl-6">{children}</ol>,
          li: ({ className: itemClass, children }) => (
            <li className={cn('my-0.5', itemClass)}>{children}</li>
          ),
          blockquote: ({ children }) => (
            <blockquote className="my-2 border-l-2 border-muted-foreground/30 pl-3 text-muted-foreground">
              {children}
            </blockquote>
          ),
          code: ({ className: codeClass, children }) => {
            const block = Boolean(codeClass)
            if (block) {
              return <code className={cn('font-mono text-[0.9em]', codeClass)}>{children}</code>
            }
            return (
              <code className="rounded bg-muted px-1 py-0.5 font-mono text-[0.9em]">{children}</code>
            )
          },
          pre: ({ children }) => (
            <pre className="my-2 overflow-x-auto rounded-md bg-muted p-3">{children}</pre>
          ),
          table: ({ children }) => (
            <div className="my-2 overflow-x-auto">
              <table className="w-full border-collapse">{children}</table>
            </div>
          ),
          th: ({ children }) => (
            <th className="border border-border px-2 py-1 text-left font-medium">{children}</th>
          ),
          td: ({ children }) => <td className="border border-border px-2 py-1">{children}</td>,
          hr: () => <hr className="my-4 border-muted" />,
          img: ({ src, alt }) => (
            <MarkdownImg src={typeof src === 'string' ? src : undefined} alt={alt} resolveAttachment={resolveAttachment} />
          ),
          del: ({ children }) => <del className="line-through">{children}</del>,
          input: ({ type, checked, ...props }) => {
            if (type === 'checkbox') {
              return (
                <input
                  {...props}
                  type="checkbox"
                  checked={Boolean(checked)}
                  disabled
                  readOnly
                  aria-label={t('Task list item')}
                  className="mr-2 align-middle"
                />
              )
            }
            return <input type={type} checked={checked} {...props} />
          },
        }}
      >
        {value}
      </Markdown>
    </div>
  )
}
