import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { InputFileMeta } from '../InputFileMeta'
import { MAX_FILE_BYTES } from '@/lib/fileEncoding'
import { bootApp, AppHarness } from '@/test/appHarness'
import { renderControl, FormHarness } from './harness'

function renderFile(options: Parameters<typeof renderControl>[1] = {}) {
  return renderControl(
    <InputFileMeta name="attachment" label="Attachment" schema={{ format: 'file' }} />,
    options,
  )
}

describe('InputFileMeta', () => {
  it('is named by its label, through the button the label points at', async () => {
    renderFile()
    const button = document.getElementById('attachment')
    expect(button?.tagName).toBe('BUTTON')
    await waitFor(() => expect(button).toHaveAccessibleName(/Attachment/))
  })

  it('offers a file picker when the value is empty JSON', () => {
    renderFile({ defaultValues: { attachment: {} } })
    expect(screen.getByText('No file')).toBeInTheDocument()
    expect(document.querySelector('input[type="file"]')).not.toBeNull()
  })

  it('opens the picker when the empty field is clicked, not only the icon', async () => {
    const user = userEvent.setup()
    const { container } = renderFile({ defaultValues: { attachment: {} } })
    const input = container.querySelector('input[type="file"]') as HTMLInputElement
    const spy = vi.spyOn(input, 'click')

    await user.click(screen.getByText('No file'))

    expect(spy).toHaveBeenCalled()
  })

  it('does not open the picker from the name once a file is shown', async () => {
    const user = userEvent.setup()
    const { container } = renderFile({
      defaultValues: {
        attachment: { file_name: 'report.pdf', content_type: 'application/pdf', size: 52133 },
      },
    })
    const input = container.querySelector('input[type="file"]') as HTMLInputElement
    const spy = vi.spyOn(input, 'click')

    await user.click(screen.getByText('report.pdf'))

    expect(spy).not.toHaveBeenCalled()
  })

  it('shows the file name after a file is chosen, and keeps the picker', async () => {
    const user = userEvent.setup()
    const { container } = renderFile({ defaultValues: { attachment: {} } })

    const input = container.querySelector('input[type="file"]') as HTMLInputElement
    await user.upload(input, new File(['Hi'], 'note.txt', { type: 'text/plain' }))

    await waitFor(() => expect(screen.getByText('note.txt')).toBeInTheDocument())
    expect(container.querySelector('input[type="file"]')).not.toBeNull()
  })

  it('clears a just-chosen file back to empty JSON', async () => {
    const user = userEvent.setup()
    const { container } = renderFile({ defaultValues: { attachment: {} } })

    const input = container.querySelector('input[type="file"]') as HTMLInputElement
    await user.upload(input, new File(['Hi'], 'note.txt', { type: 'text/plain' }))
    await waitFor(() => expect(screen.getByText('note.txt')).toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: 'Clear selection' }))

    await waitFor(() => expect(screen.getByText('No file')).toBeInTheDocument())
    expect(screen.queryByText('note.txt')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Clear selection' })).not.toBeInTheDocument()
    expect(container.querySelector('input[type="file"]')).not.toBeNull()
    expect(document.activeElement).toBe(document.getElementById('attachment'))
  })

  it('offers no Clear for an empty or required pending file', async () => {
    const user = userEvent.setup()
    renderFile({ defaultValues: { attachment: {} } })
    expect(screen.queryByRole('button', { name: 'Clear selection' })).not.toBeInTheDocument()

    const { container } = renderControl(
      <InputFileMeta name="needed" label="Needed" inputMode="required" schema={{ format: 'file' }} />,
      { defaultValues: { needed: {} } },
    )
    const input = container.querySelector('input[type="file"]') as HTMLInputElement
    await user.upload(input, new File(['Hi'], 'note.txt', { type: 'text/plain' }))
    await waitFor(() => expect(screen.getByText('note.txt')).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: 'Clear selection' })).not.toBeInTheDocument()
  })

  it('replaces a just-chosen file with another before submit', async () => {
    const user = userEvent.setup()
    const { container } = renderFile({ defaultValues: { attachment: {} } })

    const input = container.querySelector('input[type="file"]') as HTMLInputElement
    await user.upload(input, new File(['Hi'], 'note.txt', { type: 'text/plain' }))
    await waitFor(() => expect(screen.getByText('note.txt')).toBeInTheDocument())

    await user.upload(input, new File(['Bye'], 'other.md', { type: 'text/markdown' }))
    await waitFor(() => expect(screen.getByText('other.md')).toBeInTheDocument())
    expect(screen.queryByText('note.txt')).not.toBeInTheDocument()
  })

  it('shows the persisted file name, the picker, and Clear selection', () => {
    renderFile({
      defaultValues: {
        attachment: { file_name: 'report.pdf', content_type: 'application/pdf', size: 52133 },
      },
    })
    expect(screen.getByText('report.pdf')).toBeInTheDocument()
    expect(document.querySelector('input[type="file"]')).not.toBeNull()
    expect(screen.getByRole('button', { name: 'Clear selection' })).toBeInTheDocument()
  })

  it('reveals a reference-sized clear button only while the field is hovered or focused', () => {
    renderFile({
      defaultValues: {
        attachment: { file_name: 'report.pdf', content_type: 'application/pdf', size: 52133 },
      },
    })
    const clear = screen.getByRole('button', { name: 'Clear selection' })
    expect(clear.className).toMatch(/opacity-0/)
    expect(clear.className).toMatch(/group-hover\/input-group:opacity-100/)
    expect(clear.className).toMatch(/group-focus-within\/input-group:opacity-100/)
    expect(clear.querySelector('svg')).toHaveClass('h-3', 'w-3', 'opacity-50')
  })

  it('does not show a download control for a just-chosen or name-only file', () => {
    renderFile({
      defaultValues: {
        attachment: { file_name: 'report.pdf', content_type: 'application/pdf', size: 52133 },
      },
    })
    expect(screen.queryByRole('button', { name: 'Download the file' })).not.toBeInTheDocument()
  })

  it('clears a persisted file back to empty JSON', async () => {
    const user = userEvent.setup()
    renderFile({
      defaultValues: {
        attachment: { file_name: 'report.pdf', content_type: 'application/pdf', size: 52133 },
      },
    })

    await user.click(screen.getByRole('button', { name: 'Clear selection' }))

    await waitFor(() => expect(screen.getByText('No file')).toBeInTheDocument())
    expect(screen.queryByText('report.pdf')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Clear selection' })).not.toBeInTheDocument()
    expect(document.querySelector('input[type="file"]')).not.toBeNull()
  })

  it('refuses a file over the cap and keeps the picker', async () => {
    const user = userEvent.setup()
    const { container } = renderFile({ defaultValues: { attachment: {} } })
    const input = container.querySelector('input[type="file"]') as HTMLInputElement

    await user.upload(input, new File([new Uint8Array(MAX_FILE_BYTES + 1)], 'big.bin'))

    await waitFor(() => expect(screen.getByText(/is larger than/)).toBeInTheDocument())
    expect(screen.getByText('No file')).toBeInTheDocument()
    expect(container.querySelector('input[type="file"]')).not.toBeNull()
  })

  it('renders nothing when hidden', () => {
    renderControl(
      <InputFileMeta name="attachment" label="Attachment" inputMode="hidden" schema={{ format: 'file' }} />,
    )
    expect(screen.queryByText('No file')).not.toBeInTheDocument()
  })

  it('shows No file without a picker when readonly and empty', () => {
    renderControl(
      <InputFileMeta name="attachment" label="Attachment" inputMode="readonly" schema={{ format: 'file' }} />,
      { defaultValues: { attachment: {} } },
    )
    expect(screen.getByDisplayValue('No file')).toBeInTheDocument()
    expect(document.querySelector('input[type="file"]')).toBeNull()
  })
})

const STORED_FILE = {
  id: 'tst_01m8kmjw3rf859j1rmzyqvr9by',
  size: 7314,
  field: 'photo',
  entity: 'test',
  sha256: '6153a64ff310be718369afdc38953975fd28a64d235fb0887c845846732b4a4c',
  file_name: 'note.md',
  content_type: 'text/markdown',
}

describe('InputFileMeta — persisted file download', () => {
  beforeEach(async () => {
    await bootApp()
  })

  it('shows a download control right of the input, not inside it', async () => {
    const { container } = render(
      <AppHarness>
        <FormHarness defaultValues={{ attachment: STORED_FILE }}>
          <InputFileMeta name="attachment" label="Attachment" schema={{ format: 'file' }} />
        </FormHarness>
      </AppHarness>,
    )

    const download = await screen.findByRole('button', { name: 'Download the file' })
    const group = container.querySelector('[data-slot="input-group"]')
    expect(group).not.toBeNull()
    expect(download.closest('[data-slot="input-group"]')).toBeNull()
    expect(group!.compareDocumentPosition(download) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(download.className).toMatch(/\bsize-6\b/)
    expect(download.querySelector('svg')).toHaveClass('size-4')
  })

  it('hides the download control after a new file is chosen', async () => {
    const user = userEvent.setup()
    const { container } = render(
      <AppHarness>
        <FormHarness defaultValues={{ attachment: STORED_FILE }}>
          <InputFileMeta name="attachment" label="Attachment" schema={{ format: 'file' }} />
        </FormHarness>
      </AppHarness>,
    )

    await screen.findByRole('button', { name: 'Download the file' })
    const input = container.querySelector('input[type="file"]') as HTMLInputElement
    await user.upload(input, new File(['Hi'], 'other.txt', { type: 'text/plain' }))

    await waitFor(() => expect(screen.getByText('other.txt')).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: 'Download the file' })).not.toBeInTheDocument()
  })

  it('requests a fresh signed URL each time the download control is clicked', async () => {
    const user = userEvent.setup()
    render(
      <AppHarness>
        <FormHarness defaultValues={{ attachment: STORED_FILE }}>
          <InputFileMeta name="attachment" label="Attachment" schema={{ format: 'file' }} />
        </FormHarness>
      </AppHarness>,
    )

    const download = await screen.findByRole('button', { name: 'Download the file' })
    performance.clearResourceTimings()
    const clicking = user.click(download)
    await waitFor(() => {
      expect(download).toHaveAttribute('aria-busy', 'true')
      expect(download.querySelector('svg.animate-spin')).not.toBeNull()
    })
    await clicking

    await expect
      .poll(
        () =>
          performance
            .getEntriesByType('resource')
            .some((entry) => entry.name.includes('/rpc/get_file_url')),
        { timeout: 15000, interval: 250 },
      )
      .toBe(true)
  })
})
