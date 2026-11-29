import { describe, it, expect, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SchemaForm } from '../SchemaForm'
import type { SchemaObject } from 'ajv'
import { bytesToBase64 } from '@/lib/fileEncoding'

const schema: SchemaObject = {
  type: 'object',
  properties: {
    title: { type: 'string', format: 'text', title: 'Title' },
    attachment: { format: 'file', title: 'Attachment' },
  },
}

const requiredSchema: SchemaObject = {
  type: 'object',
  properties: {
    attachment: { format: 'file', title: 'Attachment', inputMode: 'required' },
  },
}

describe('SchemaForm file format', () => {
  it('uses a file picker, not the JSON editor, for format file', () => {
    render(<SchemaForm schema={schema} />)
    expect(screen.getByText('No file')).toBeInTheDocument()
    expect(document.querySelector('input[type="file"]')).not.toBeNull()
    expect(document.querySelector('.cm-editor')).toBeNull()
  })

  it('submits a chosen file as metadata plus write-only base64 content', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    const { container } = render(<SchemaForm schema={schema} onSubmit={onSubmit} />)

    const input = container.querySelector('input[type="file"]') as HTMLInputElement
    await user.upload(input, new File(['Hi'], 'note.txt', { type: 'text/plain' }))
    await waitFor(() => expect(screen.getByText('note.txt')).toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: /submit/i }))

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({
        title: '',
        attachment: {
          content: bytesToBase64(new Uint8Array([0x48, 0x69])),
          file_name: 'note.txt',
          content_type: 'text/plain',
          size: 2,
        },
      })
    })
  })

  it('does not submit a persisted file whose content the response no longer has', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(
      <SchemaForm
        schema={schema}
        initialValue={{
          title: 'Existing',
          attachment: { file_name: 'report.pdf', content_type: 'application/pdf', size: 52133 },
        }}
        onSubmit={onSubmit}
      />,
    )

    expect(screen.getByText('report.pdf')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /submit/i }))

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({ title: 'Existing' })
    })
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty('attachment')
  })

  it('submits empty JSON after a persisted file is cleared', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(
      <SchemaForm
        schema={schema}
        initialValue={{
          title: 'Existing',
          attachment: { file_name: 'report.pdf', content_type: 'application/pdf', size: 52133 },
        }}
        onSubmit={onSubmit}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'Clear selection' }))
    await waitFor(() => expect(screen.getByText('No file')).toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: /submit/i }))

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({ title: 'Existing', attachment: {} })
    })
  })

  it('submits empty JSON after a chosen file is cleared', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    const { container } = render(
      <SchemaForm schema={schema} initialValue={{ title: 'Draft', attachment: {} }} onSubmit={onSubmit} />,
    )

    const input = container.querySelector('input[type="file"]') as HTMLInputElement
    await user.upload(input, new File(['Hi'], 'note.txt', { type: 'text/plain' }))
    await waitFor(() => expect(screen.getByText('note.txt')).toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: 'Clear selection' }))
    await waitFor(() => expect(screen.getByText('No file')).toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: /submit/i }))

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({ title: 'Draft', attachment: {} })
    })
  })

  it('submits empty JSON when the picker was left empty', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(<SchemaForm schema={schema} initialValue={{ title: 'None', attachment: {} }} onSubmit={onSubmit} />)

    await user.click(screen.getByRole('button', { name: /submit/i }))

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({ title: 'None', attachment: {} })
    })
  })

  it('rejects an empty required file', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(<SchemaForm schema={requiredSchema} onSubmit={onSubmit} />)

    await user.click(screen.getByRole('button', { name: /submit/i }))

    await waitFor(() => expect(screen.getByText(/must not be empty/i)).toBeInTheDocument())
    expect(onSubmit).not.toHaveBeenCalled()
  })
})
