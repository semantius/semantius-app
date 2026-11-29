import { describe, expect, it } from 'vitest'
import { attachablesForForm } from './attachables'
import type { Attachable } from '@/types/metadata'

const COMMENTS: Attachable = {
  entity_name: 'comments',
  singular_label: 'Comment',
  plural_label: 'Comments',
  icon_name: 'message-square',
  view_permission: 'public:read',
  edit_permission: 'public:write',
}

describe('attachablesForForm', () => {
  it('returns the array on an existing-record form', () => {
    expect(attachablesForForm('edit', [COMMENTS])).toEqual([COMMENTS])
    expect(attachablesForForm('view', [COMMENTS])).toEqual([COMMENTS])
  })

  it('returns nothing on an add-record form', () => {
    expect(attachablesForForm('create', [COMMENTS])).toEqual([])
  })

  it('returns nothing when the array is missing or empty', () => {
    expect(attachablesForForm('edit', undefined)).toEqual([])
    expect(attachablesForForm('edit', null)).toEqual([])
    expect(attachablesForForm('edit', [])).toEqual([])
  })
})
