import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent, type ReactNode } from 'react'
import { Toolbar } from '@base-ui/react/toolbar'
import {
  Bold,
  Code,
  Heading,
  Italic,
  Link,
  List,
  ListOrdered,
  ListTodo,
  Paperclip,
  Quote,
  Undo2,
} from 'lucide-react'
import { toast } from 'sonner'
import { buttonVariants } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui-ext/tabs'
import { PlatformShortcut } from '@/components/ui-ext/platform-shortcut'
import { useMarkdownAttachments } from '@/components/form/MarkdownAttachmentsContext'
import {
  formatMarkdownFileSnippet,
  formatPendingHref,
  placeMarkdownFileSnippet,
} from '@/components/form/markdownAttachments'
import { MAX_FILE_BYTES } from '@/lib/fileEncoding'
import { formatByteSize } from '@/lib/number-format'
import { cn } from '@/lib/utils'
import { useFormattingLocale, useT } from '@/i18n'
import { applyMarkdownStyle, insertText, type MarkdownStyleName } from './markdown-styles'
import { MarkdownView } from './markdown-view'

const WRITE = 'write'
const PREVIEW = 'preview'
const MAX_IMAGE_SIDE = 2560
const JPEG_QUALITY = 0.85
const EDITOR_MIN_H = 'min-h-40'

export interface MarkdownEditorProps {
  id: string
  value: string
  onChange: (value: string) => void
  onBlur?: () => void
  disabled?: boolean
  readOnly?: boolean
  /** Render HTML only — no Write/Preview chrome. Used when the field cannot be edited. */
  previewOnly?: boolean
  /** Selected tab on first paint. Create defaults to Write; opening an existing record defaults to Preview. */
  defaultTab?: typeof WRITE | typeof PREVIEW
  'aria-labelledby'?: string
  'aria-describedby'?: string
  'aria-invalid'?: boolean
}

export async function prepareMarkdownFile(file: File): Promise<File> {
  if (file.size <= MAX_FILE_BYTES) return file
  if (!file.type.startsWith('image/')) {
    throw new Error('too-large')
  }
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new Error('undecodable')
  }
  try {
    const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(bitmap.width, bitmap.height))
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('undecodable')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(bitmap, 0, 0, width, height)
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY)
    })
    if (!blob || blob.size > MAX_FILE_BYTES) throw new Error('too-large')
    const name = file.name.replace(/\.[^.]+$/, '') + '.jpg'
    return new File([blob], name, { type: 'image/jpeg' })
  } finally {
    bitmap.close()
  }
}

function isHttpUrl(text: string): boolean {
  try {
    const url = new URL(text)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

function matchListLine(line: string): { indent: string; nextMarker: string; markerLength: number } | null {
  const task = /^(\s*)- \[([ xX])\] (.*)$/.exec(line)
  if (task) {
    return { indent: task[1], nextMarker: '- [ ] ', markerLength: task[1].length + 6 }
  }
  const ul = /^(\s*)([-*]) (.*)$/.exec(line)
  if (ul) {
    return { indent: ul[1], nextMarker: `${ul[2]} `, markerLength: ul[1].length + 2 }
  }
  const ol = /^(\s*)(\d+)\. (.*)$/.exec(line)
  if (ol) {
    const n = Number.parseInt(ol[2], 10)
    return { indent: ol[1], nextMarker: `${n + 1}. `, markerLength: ol[1].length + ol[2].length + 2 }
  }
  return null
}

function continueList(textarea: HTMLTextAreaElement): boolean {
  if (textarea.selectionStart !== textarea.selectionEnd) return false
  const value = textarea.value
  const pos = textarea.selectionStart
  const lineStart = value.lastIndexOf('\n', pos - 1) + 1
  const lineEndIdx = value.indexOf('\n', pos)
  const lineEnd = lineEndIdx === -1 ? value.length : lineEndIdx
  const line = value.slice(lineStart, lineEnd)
  const matched = matchListLine(line)
  if (!matched) return false
  const afterMarker = line.slice(matched.markerLength)
  if (afterMarker.trim() === '') {
    textarea.setSelectionRange(lineStart, pos)
    insertText(textarea, { text: '', selectionStart: lineStart, selectionEnd: lineStart })
    return true
  }
  const inserted = `\n${matched.indent}${matched.nextMarker}`
  insertText(textarea, {
    text: inserted,
    selectionStart: pos + inserted.length,
    selectionEnd: pos + inserted.length,
  })
  return true
}

function isMod(event: KeyboardEvent): boolean {
  return event.metaKey || event.ctrlKey
}

function hasFileType(transfer: DataTransfer | null): boolean {
  if (!transfer) return false
  return Array.from(transfer.types).includes('Files')
}

export function MarkdownEditor({
  id,
  value,
  onChange,
  onBlur,
  disabled,
  readOnly,
  previewOnly,
  defaultTab,
  'aria-labelledby': ariaLabelledBy,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
}: MarkdownEditorProps) {
  const t = useT()
  const locale = useFormattingLocale()
  const attachments = useMarkdownAttachments()
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const selectionRef = useRef({ start: 0, end: 0 })
  const [tab, setTab] = useState(defaultTab === PREVIEW ? PREVIEW : WRITE)
  const [dragging, setDragging] = useState(false)
  const dragDepth = useRef(0)

  const rememberSelection = () => {
    const textarea = textareaRef.current
    if (!textarea) return
    selectionRef.current = { start: textarea.selectionStart, end: textarea.selectionEnd }
  }

  const togglePreview = useCallback(() => {
    setTab((current) => {
      const next = current === WRITE ? PREVIEW : WRITE
      queueMicrotask(() => {
        if (next === WRITE) textareaRef.current?.focus()
        else rootRef.current?.focus()
      })
      return next
    })
  }, [])

  useEffect(() => {
    if (tab !== WRITE) return
    const textarea = textareaRef.current
    const root = rootRef.current
    if (textarea && (document.activeElement === root || document.activeElement === document.body)) {
      textarea.focus()
    }
  }, [tab])

  useEffect(() => {
    function onKey(event: globalThis.KeyboardEvent) {
      if (event.isComposing || event.key === 'Process') return
      if (!(event.metaKey || event.ctrlKey) || !event.shiftKey || event.altKey) return
      if (event.code !== 'KeyP') return
      const root = rootRef.current
      const target = event.target
      if (!root || !(target instanceof Node) || !root.contains(target)) return
      event.preventDefault()
      event.stopPropagation()
      togglePreview()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [togglePreview])

  const applyStyle = useCallback((name: MarkdownStyleName) => {
    const textarea = textareaRef.current
    if (!textarea || disabled || readOnly) return
    applyMarkdownStyle(textarea, name)
    onChange(textarea.value)
  }, [disabled, onChange, readOnly])

  const undo = useCallback(() => {
    const textarea = textareaRef.current
    if (!textarea || disabled || readOnly) return
    textarea.focus()
    document.execCommand('undo')
    onChange(textarea.value)
  }, [disabled, onChange, readOnly])

  const addFiles = useCallback(async (list: FileList | File[]) => {
    const textarea = textareaRef.current
    if (!textarea || !attachments.target || disabled || readOnly) return
    const files = Array.from(list)
    textarea.focus()
    textarea.setSelectionRange(selectionRef.current.start, selectionRef.current.end)
    for (const file of files) {
      try {
        const prepared = await prepareMarkdownFile(file)
        const pending = attachments.queueFile(prepared)
        if (!pending) continue
        const href = formatPendingHref(pending.id)
        const snippet = formatMarkdownFileSnippet(
          pending.name,
          href,
          prepared.type.startsWith('image/'),
        )
        const placed = placeMarkdownFileSnippet(textarea.value, textarea.selectionStart, snippet)
        textarea.setSelectionRange(placed.insertAt, placed.insertAt)
        insertText(textarea, {
          text: placed.text,
          selectionStart: placed.caret,
          selectionEnd: placed.caret,
        })
        selectionRef.current = { start: placed.caret, end: placed.caret }
        onChange(textarea.value)
      } catch (error) {
        const reason = error instanceof Error ? error.message : 'too-large'
        if (reason === 'undecodable') {
          toast.error(t('The image {name} could not be processed', { name: file.name }))
        } else {
          toast.error(
            t('The file {name} is larger than {limit}', {
              name: file.name,
              limit: formatByteSize(MAX_FILE_BYTES, locale),
            }),
          )
        }
      }
    }
  }, [attachments, disabled, locale, onChange, readOnly, t])

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing || event.key === 'Process') return
    const textarea = event.currentTarget

    if (event.key === 'Tab') return
    if (event.key === 'Enter' && event.shiftKey) return

    if (event.key === 'Enter' && !isMod(event) && !event.altKey) {
      if (continueList(textarea)) {
        event.preventDefault()
        onChange(textarea.value)
      }
      return
    }

    if (!isMod(event) || event.altKey) return
    if (event.shiftKey && event.code === 'KeyP') return

    if (tab !== WRITE || disabled || readOnly) return

    let style: MarkdownStyleName | null = null
    if (!event.shiftKey && event.code === 'KeyB') style = 'bold'
    else if (!event.shiftKey && event.code === 'KeyI') style = 'italic'
    else if (!event.shiftKey && event.code === 'KeyE') style = 'code'
    else if (!event.shiftKey && event.code === 'KeyK') style = 'link'
    else if (event.shiftKey && event.code === 'Period') style = 'quote'
    else if (event.shiftKey && event.code === 'Digit7') style = 'ordered-list'
    else if (event.shiftKey && event.code === 'Digit8') style = 'unordered-list'

    if (!style) return
    event.preventDefault()
    event.stopPropagation()
    applyStyle(style)
  }

  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const textarea = event.currentTarget
    rememberSelection()
    const text = event.clipboardData.getData('text/plain')
    const files = event.clipboardData.files
    const start = textarea.selectionStart
    const end = textarea.selectionEnd
    if (start !== end && text && isHttpUrl(text.trim())) {
      event.preventDefault()
      const selected = textarea.value.slice(start, end)
      const replacement = `[${selected}](${text.trim()})`
      insertText(textarea, {
        text: replacement,
        selectionStart: start + replacement.length,
        selectionEnd: start + replacement.length,
      })
      onChange(textarea.value)
      return
    }
    if (files.length > 0 && !text && attachments.target) {
      event.preventDefault()
      void addFiles(files)
    }
  }

  const onDragEnter = (event: DragEvent) => {
    if (!attachments.target || disabled || readOnly || !hasFileType(event.dataTransfer)) return
    event.preventDefault()
    dragDepth.current += 1
    setDragging(true)
  }
  const onDragLeave = (event: DragEvent) => {
    event.preventDefault()
    dragDepth.current = Math.max(0, dragDepth.current - 1)
    if (dragDepth.current === 0) setDragging(false)
  }
  const onDragOver = (event: DragEvent) => {
    if (!attachments.target || disabled || readOnly || !hasFileType(event.dataTransfer)) return
    event.preventDefault()
  }
  const onDrop = (event: DragEvent) => {
    if (!attachments.target || disabled || readOnly) return
    event.preventDefault()
    dragDepth.current = 0
    setDragging(false)
    if (event.dataTransfer.files.length > 0) void addFiles(event.dataTransfer.files)
  }

  const showAttach = Boolean(attachments.target) && !disabled && !readOnly && !previewOnly
  const emptyPreview = value.trim() === ''

  function toolButton(
    label: string,
    style: MarkdownStyleName | 'undo',
    icon: ReactNode,
    shortcut?: { keyLabel: string; shift?: boolean },
  ) {
    return (
      <Tooltip>
        <TooltipTrigger
          render={
            <Toolbar.Button
              type="button"
              aria-label={label}
              disabled={disabled || readOnly}
              className={cn(
                buttonVariants({ variant: 'ghost', size: 'icon-sm' }),
                'rounded-md text-muted-foreground hover:bg-accent hover:text-foreground',
              )}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => {
                if (style === 'undo') undo()
                else applyStyle(style)
              }}
            />
          }
        >
          {icon}
        </TooltipTrigger>
        <TooltipContent className="flex items-center gap-1.5">
          <span>{label}</span>
          {shortcut ? (
            <PlatformShortcut
              keyLabel={shortcut.shift ? `⇧${shortcut.keyLabel}` : shortcut.keyLabel}
            />
          ) : null}
        </TooltipContent>
      </Tooltip>
    )
  }

  if (previewOnly) {
    return (
      <MarkdownView
        value={value}
        labelledBy={ariaLabelledBy}
        describedBy={ariaDescribedBy}
      />
    )
  }

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      data-slot="markdown-editor"
      className={cn(
        'overflow-hidden rounded-2xl border bg-input/50',
        ariaInvalid ? 'border-destructive ring-3 ring-destructive/20' : 'border-input-border',
        dragging && 'outline-dashed outline-2 outline-offset-2 outline-primary',
        (disabled || readOnly) && 'opacity-50',
      )}
      onDragEnter={onDragEnter}
      onDragLeave={onDragLeave}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      <Tabs
        value={tab}
        onValueChange={(next) => {
          if (typeof next === 'string') setTab(next)
        }}
        className="gap-0"
      >
        <div
          data-slot="markdown-editor-header"
          className="flex flex-wrap items-stretch gap-x-1 border-b border-input-border bg-muted/50 px-1"
        >
          <TabsList
            variant="line"
            className="h-auto min-h-9 shrink-0 self-stretch bg-transparent p-0 group-data-horizontal/tabs:h-auto"
          >
            {/*
              Line tabs paint their indicator at bottom-[-5px], which sits below
              this header's border with a gap. Pin it to the hairline instead.
            */}
            <TabsTrigger
              value={WRITE}
              className="h-full rounded-none px-3 group-data-horizontal/tabs:after:bottom-[-1px]"
            >
              {t('Write')}
            </TabsTrigger>
            <TabsTrigger
              value={PREVIEW}
              className="h-full rounded-none px-3 group-data-horizontal/tabs:after:bottom-[-1px]"
            >
              {t('Preview')}
            </TabsTrigger>
          </TabsList>
          {tab === WRITE ? (
            <Toolbar.Root
              aria-label={t('Markdown formatting')}
              className="ml-auto flex flex-wrap items-center gap-0.5 py-0.5"
            >
              <Toolbar.Group className="flex flex-wrap items-center">
                {toolButton(t('Heading'), 'header-3', <Heading />, undefined)}
                {toolButton(t('Bold'), 'bold', <Bold />, { keyLabel: 'B' })}
                {toolButton(t('Italic'), 'italic', <Italic />, { keyLabel: 'I' })}
                {toolButton(t('Quote'), 'quote', <Quote />, { keyLabel: '.', shift: true })}
                {toolButton(t('Code'), 'code', <Code />, { keyLabel: 'E' })}
                {toolButton(t('Link'), 'link', <Link />, { keyLabel: 'K' })}
              </Toolbar.Group>
              <Toolbar.Separator className="mx-1 h-5 w-px bg-border" />
              <Toolbar.Group className="flex flex-wrap items-center">
                {toolButton(t('Bulleted list'), 'unordered-list', <List />, { keyLabel: '8', shift: true })}
                {toolButton(t('Numbered list'), 'ordered-list', <ListOrdered />, { keyLabel: '7', shift: true })}
                {toolButton(t('Task list'), 'task-list', <ListTodo />, undefined)}
              </Toolbar.Group>
              <Toolbar.Separator className="mx-1 h-5 w-px bg-border" />
              <Toolbar.Group className="flex flex-wrap items-center">
                {toolButton(t('Undo'), 'undo', <Undo2 />, undefined)}
              </Toolbar.Group>
            </Toolbar.Root>
          ) : null}
        </div>
        <TabsContent value={WRITE} className="flex flex-col">
          <Textarea
            ref={textareaRef}
            id={id}
            value={value}
            onChange={(event) => {
              rememberSelection()
              onChange(event.target.value)
            }}
            onSelect={rememberSelection}
            onClick={rememberSelection}
            onKeyUp={rememberSelection}
            onBlur={() => {
              rememberSelection()
              onBlur?.()
            }}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            disabled={disabled}
            readOnly={readOnly}
            rows={8}
            aria-labelledby={ariaLabelledBy}
            aria-describedby={ariaDescribedBy}
            aria-invalid={ariaInvalid}
            className={cn('rounded-none border-0 bg-transparent shadow-none focus-visible:ring-0', EDITOR_MIN_H)}
          />
          {showAttach ? (
            <button
              type="button"
              className="flex items-center gap-1.5 border-t border-dashed border-input-border px-3 py-2 text-left text-xs text-muted-foreground hover:bg-muted/40"
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => {
                rememberSelection()
                fileInputRef.current?.click()
              }}
            >
              <Paperclip className="size-3.5 shrink-0" aria-hidden="true" />
              {t('Paste, drop, or click to add files')}
            </button>
          ) : null}
          {showAttach ? (
            <input
              ref={fileInputRef}
              type="file"
              multiple
              hidden
              onChange={(event) => {
                if (event.target.files?.length) void addFiles(event.target.files)
                event.target.value = ''
              }}
            />
          ) : null}
        </TabsContent>
        <TabsContent value={PREVIEW} className={cn('px-3 py-2', EDITOR_MIN_H)}>
          {emptyPreview ? (
            <p className="text-muted-foreground">{t('Nothing to preview')}</p>
          ) : (
            <MarkdownView value={value} />
          )}
        </TabsContent>
      </Tabs>
    </div>
  )
}
