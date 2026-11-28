import { describe, it, expect, vi, afterEach } from 'vitest'
import formats from 'sem-schema/formats.json'
import { assertSupportedFormats, isSyntheticProperty, resolveControl } from './resolveControl'
import { controls } from './controls'

describe('resolveControl', () => {
  it('answers the registry entry for every catalog format', () => {
    for (const format of Object.keys(formats)) {
      expect(resolveControl({ format }), format).toBe(controls[format as keyof typeof controls])
    }
  })

  it('falls unknown names back to the text control', () => {
    expect(resolveControl({ format: 'no-such-format' })).toBe(controls.text)
    expect(resolveControl({ format: 'Text' })).toBe(controls.text)
    // Prototype names are not catalog formats (`isFormatName` uses Object.hasOwn),
    // so they take the same unknown-name path rather than resolving as themselves.
    expect(resolveControl({ format: 'toString' })).toBe(controls.text)
    expect(resolveControl({ format: 'constructor' })).toBe(controls.text)
  })

  it.each([undefined, '', 42, null])('does not resolve %p', (format) => {
    expect(resolveControl({ format })).toBeUndefined()
  })

  it('skips the synthetic label companions', () => {
    expect(isSyntheticProperty({ ctype: '_label' })).toBe(true)
    expect(isSyntheticProperty({ ctype: 'fk_label' })).toBe(true)
    expect(isSyntheticProperty({ ctype: 'label' })).toBe(false)
    expect(isSyntheticProperty({})).toBe(false)
  })
})

describe('assertSupportedFormats', () => {
  const ok = { properties: { name: { type: 'string', format: 'text' } } }

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('accepts a schema whose every property resolves', () => {
    expect(() => assertSupportedFormats(ok)).not.toThrow()
  })

  it('accepts an empty schema', () => {
    expect(() => assertSupportedFormats({})).not.toThrow()
  })

  it('names the field and its label when a format is missing', () => {
    let thrown: Error | undefined
    try {
      assertSupportedFormats({ properties: { ship_via: { type: 'integer', title: 'Shipper' } } })
    } catch (err) {
      thrown = err as Error
    }
    // The message is the untranslated ICU template; the values ride on `cause`.
    expect(thrown?.message).toBe('{label} ({field}) has no format.')
    expect((thrown?.cause as Record<string, unknown>)?.values).toEqual({
      label: 'Shipper',
      field: 'ship_via',
    })
  })

  it('logs an unknown format by name and does not throw', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() =>
      assertSupportedFormats({
        properties: { notes: { type: 'string', format: 'no-such-format', title: 'Notes' } },
      }),
    ).not.toThrow()
    expect(spy).toHaveBeenCalledWith(
      'Notes (notes) has the format "no-such-format", which is not supported.',
    )
  })

  it('falls back to the field name when the property has no title', () => {
    try {
      assertSupportedFormats({ properties: { ship_via: {} } })
    } catch (err) {
      expect((err as Error).cause).toMatchObject({ values: { label: 'ship_via' } })
    }
  })

  it('lists every missing format in details, and logs unknown names instead of throwing for them', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    let thrown: Error | undefined
    try {
      assertSupportedFormats({
        properties: {
          ok_field: { type: 'string', format: 'text' },
          missing: { type: 'string' },
          unknown: { type: 'string', format: 'no-such-format' },
        },
      })
    } catch (err) {
      thrown = err as Error
    }
    expect(thrown).toBeDefined()
    const details = thrown?.cause as { details?: string }
    expect(details.details).toBe('missing: ')
    expect(details.details).not.toContain('ok_field')
    expect(details.details).not.toContain('unknown')
    expect(spy).toHaveBeenCalledWith(
      'unknown (unknown) has the format "no-such-format", which is not supported.',
    )
  })

  it('checks hidden and readonly fields too', () => {
    // A hidden field is still submitted and a readonly one is still rendered, so
    // neither is exempt from having a control.
    for (const inputMode of ['hidden', 'readonly', 'disabled']) {
      expect(() =>
        assertSupportedFormats({ properties: { x: { type: 'string', inputMode } } }),
      ).toThrow()
    }
  })

  it('does not throw for a synthetic label companion without a format', () => {
    expect(() =>
      assertSupportedFormats({ properties: { _label: { type: 'string', ctype: '_label' } } }),
    ).not.toThrow()
  })
})
