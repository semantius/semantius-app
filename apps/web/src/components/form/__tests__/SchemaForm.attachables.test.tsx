import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { SchemaObject } from 'ajv'
import { SchemaForm } from '../SchemaForm'

/**
 * The attachables section sits to the right of the form when leftover width is
 * at least 380px, and below it otherwise. Measured in a real browser against
 * the container, not the viewport: the same form renders in a page and in a
 * Sheet.
 */

const SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    name: { type: 'string', format: 'text', title: 'Name' },
  },
}

function layout(width: number) {
  const { container } = render(
    <div style={{ width }}>
      <SchemaForm schema={SCHEMA} />
    </div>,
  )
  const form = container.querySelector('form')
  const panel = container.querySelector('[data-slot=attachables]')
  if (!(form instanceof HTMLElement) || !(panel instanceof HTMLElement)) {
    throw new Error('form or attachables missing')
  }
  return { form, panel, formBox: form.getBoundingClientRect(), panelBox: panel.getBoundingClientRect() }
}

describe('SchemaForm attachables', () => {
  it('is labeled Attachables and is 380px tall', () => {
    render(
      <div style={{ width: 800 }}>
        <SchemaForm schema={SCHEMA} />
      </div>,
    )
    const region = screen.getByRole('complementary', { name: 'Attachables' })
    const placeholder = region.querySelector('[data-slot=attachables]')
    expect(placeholder).toBeTruthy()
    expect(placeholder!.getBoundingClientRect().height).toBe(380)
  })

  it('sits to the right of the form when leftover width is at least 380px', () => {
    // 1250 form + 24 gap + 380 attachables = 1654, plus a little room so the
    // attachables column can grow.
    const { formBox, panelBox } = layout(1800)
    expect(panelBox.left).toBeGreaterThan(formBox.right)
    expect(panelBox.top).toBeCloseTo(formBox.top, 0)
    expect(panelBox.width).toBeGreaterThanOrEqual(380)
    expect(panelBox.height).toBe(380)
  })

  it('sits below the form when leftover width is under 380px', () => {
    const { formBox, panelBox, panel } = layout(1400)
    expect(panelBox.top).toBeGreaterThan(formBox.bottom)
    expect(panelBox.height).toBe(380)
    // Below the form the panel is the full width of the attachables section
    // (the form's container), not capped at the form's 1250px.
    expect(panelBox.width).toBeGreaterThan(1250)
    expect(getComputedStyle(panel).width).not.toBe('0px')
  })
})
