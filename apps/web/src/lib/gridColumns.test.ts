import { describe, it, expect } from 'vitest'
import { isSkippedGridColumn, isSkippedGridProperty } from './gridColumns'

describe('isSkippedGridColumn', () => {
  it('shows updated_at and hides the other audit fields', () => {
    expect(isSkippedGridColumn('updated_at')).toBe(false)
    expect(isSkippedGridColumn('created_at')).toBe(true)
    expect(isSkippedGridColumn('created_by')).toBe(true)
    expect(isSkippedGridColumn('updated_by')).toBe(true)
  })

  it('hides other timestamp columns and internal names', () => {
    expect(isSkippedGridColumn('deleted_at')).toBe(true)
    expect(isSkippedGridColumn('_label')).toBe(true)
    expect(isSkippedGridColumn('name')).toBe(false)
    expect(isSkippedGridColumn('status')).toBe(false)
  })

  it('hides generated labels and filter properties', () => {
    expect(isSkippedGridProperty('users', { ctype: 'filter' })).toBe(true)
    expect(isSkippedGridProperty('_label', { ctype: '_label' })).toBe(true)
    expect(isSkippedGridProperty('name', { ctype: 'label' })).toBe(false)
  })
})
