import { describe, it, expect } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { FormatValueField } from './FormatValueField'

describe('FormatValueField', () => {
  it('is just the value text as a link in view mode', () => {
    render(
      <FormatValueField href="https://example.com" valueText="https://example.com" id="site" readonly>
        <input id="site" />
      </FormatValueField>,
    )
    const link = screen.getByRole('link', { name: 'https://example.com' })
    expect(link).toHaveAttribute('href', 'https://example.com')
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })

  it('overlays the value text as a link while the editor is not focused', async () => {
    const user = userEvent.setup()
    render(
      <div>
        <label htmlFor="site">Home page</label>
        <FormatValueField href="https://example.com" valueText="https://example.com" id="site" readonly={false}>
          <input id="site" defaultValue="https://example.com" />
        </FormatValueField>
      </div>,
    )
    expect(screen.getByRole('link', { name: 'https://example.com' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Home page' })).toBeInTheDocument()
    await user.click(screen.getByText('Home page'))
    expect(screen.queryByRole('link', { name: 'https://example.com' })).not.toBeInTheDocument()
  })

  it('keeps the overlay link mounted when the link itself is focused', () => {
    render(
      <div>
        <label htmlFor="site">Home page</label>
        <FormatValueField href="https://example.com" valueText="https://example.com" id="site" readonly={false}>
          <input id="site" defaultValue="https://example.com" />
        </FormatValueField>
      </div>,
    )
    const link = screen.getByRole('link', { name: 'https://example.com' })
    fireEvent.focus(link)
    fireEvent.click(link)
    expect(screen.getByRole('link', { name: 'https://example.com' })).toBeInTheDocument()
  })

  it('renders the editor when there is no href', () => {
    render(
      <FormatValueField valueText="" id="site" readonly={false}>
        <input id="site" aria-label="Home page" />
      </FormatValueField>,
    )
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Home page' })).toBeInTheDocument()
  })
})
