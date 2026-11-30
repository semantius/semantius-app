import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { SchemaObject } from 'ajv'
import { SchemaForm } from '../SchemaForm'

/**
 * The attachables section sits to the right of the fields when leftover width
 * is at least 380px, and below the fields (above Submit) otherwise. Measured
 * in a real browser against the container, not the viewport: the same form
 * renders in a page and in a Sheet.
 */

const SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    name: { type: 'string', format: 'text', title: 'Name' },
  },
}

const PLACEHOLDER = <div data-slot="attachables" className="attachables-placeholder" />

function layout(width: number) {
  const { container } = render(
    <div style={{ width }}>
      <SchemaForm schema={SCHEMA} attachables={PLACEHOLDER} />
    </div>,
  )
  const fields = container.querySelector('.grid-container')
  const panel = container.querySelector('[data-slot=attachables]')
  const submit = screen.getByRole('button', { name: 'Submit' })
  if (!(fields instanceof HTMLElement) || !(panel instanceof HTMLElement)) {
    throw new Error('fields or attachables missing')
  }
  return {
    fields,
    panel,
    submit,
    fieldsBox: fields.getBoundingClientRect(),
    panelBox: panel.getBoundingClientRect(),
    submitBox: submit.getBoundingClientRect(),
  }
}

describe('SchemaForm attachables', () => {
  it('is absent when the attachables slot is empty', () => {
    render(<SchemaForm schema={SCHEMA} />)
    expect(screen.queryByRole('complementary', { name: 'Attachables' })).toBeNull()
  })

  it('is absent on an add-record form even when the slot is passed', () => {
    render(
      <div style={{ width: 800 }}>
        <SchemaForm schema={SCHEMA} formMode="create" attachables={PLACEHOLDER} />
      </div>,
    )
    expect(screen.queryByRole('complementary', { name: 'Attachables' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Submit' })).toBeTruthy()
  })

  it('is labeled Attachables; the green placeholder is 380px tall', () => {
    render(
      <div style={{ width: 800 }}>
        <SchemaForm schema={SCHEMA} attachables={PLACEHOLDER} />
      </div>,
    )
    const region = screen.getByRole('complementary', { name: 'Attachables' })
    const placeholder = region.querySelector('[data-slot=attachables]')
    expect(placeholder).toBeTruthy()
    expect(placeholder!.getBoundingClientRect().height).toBe(380)
  })

  it('sizes the panel to the slot, including when the slot is shorter than 380px', () => {
    render(
      <div style={{ width: 800 }}>
        <SchemaForm
          schema={SCHEMA}
          attachables={<div data-slot="attachables" style={{ height: 120 }} />}
        />
      </div>,
    )
    const region = screen.getByRole('complementary', { name: 'Attachables' })
    expect(region.getBoundingClientRect().height).toBeGreaterThanOrEqual(120)
    expect(region.getBoundingClientRect().height).toBeLessThan(380)
  })

  it('grows with the slot when the slot is taller than 380px', () => {
    render(
      <div style={{ width: 800 }}>
        <SchemaForm
          schema={SCHEMA}
          attachables={<div data-slot="attachables" style={{ height: 520 }} />}
        />
      </div>,
    )
    const region = screen.getByRole('complementary', { name: 'Attachables' })
    expect(region.getBoundingClientRect().height).toBeGreaterThanOrEqual(520)
  })

  it('sits to the right of the fields when leftover width is at least 380px', () => {
    // 1250 fields + 24 gap + 380 attachables = 1654, plus a little room so the
    // attachables column can grow.
    const { fieldsBox, panelBox, submitBox } = layout(1800)
    expect(panelBox.left).toBeGreaterThan(fieldsBox.right)
    expect(panelBox.top).toBeCloseTo(fieldsBox.top, 0)
    expect(panelBox.width).toBeGreaterThanOrEqual(380)
    expect(panelBox.height).toBe(380)
    expect(submitBox.top).toBeGreaterThan(fieldsBox.bottom)
  })

  it('sits below the fields and above Submit when leftover width is under 380px', () => {
    const { fieldsBox, panelBox, panel, submitBox } = layout(1400)
    expect(panelBox.top).toBeGreaterThan(fieldsBox.bottom)
    expect(submitBox.top).toBeGreaterThanOrEqual(panelBox.bottom - 1)
    expect(panelBox.height).toBe(380)
    // Below the fields the panel is the full width of the form container, not
    // capped at the field grid's 1250px.
    expect(panelBox.width).toBeGreaterThan(1250)
    expect(getComputedStyle(panel).width).not.toBe('0px')
  })
})
