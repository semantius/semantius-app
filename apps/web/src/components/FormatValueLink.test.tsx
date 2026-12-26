import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { FormatValueLink } from './FormatValueLink'

describe('FormatValueLink', () => {
  it('is a real link around the text, opening in a new tab', () => {
    render(<FormatValueLink href="https://example.com">https://example.com</FormatValueLink>)
    const link = screen.getByRole('link', { name: 'https://example.com' })
    expect(link).toHaveAttribute('href', 'https://example.com')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(link.className).toMatch(/hover:underline/)
  })

  it('wraps only the value text, so a mailto is the address itself', () => {
    render(<FormatValueLink href="mailto:user@example.com">user@example.com</FormatValueLink>)
    const link = screen.getByRole('link', { name: 'user@example.com' })
    expect(link).toHaveAttribute('href', 'mailto:user@example.com')
    expect(link.textContent).toBe('user@example.com')
  })
})
