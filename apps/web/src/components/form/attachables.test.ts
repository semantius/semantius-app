import { describe, expect, it } from 'vitest'
import {
  attachableAttachedToFilter,
  attachableLinksEmbed,
  attachablesForForm,
  attachableWriteGuardMode,
  canonicalRecordRef,
  isAttachableWriteGuardField,
  recordRef,
} from './attachables'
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

describe('attachable record queries', () => {
  it('builds the parent record ref', () => {
    expect(recordRef('customers', 'ALFKI')).toBe('customers:ALFKI')
    expect(recordRef('orders', 10248)).toBe('orders:10248')
  })

  it('joins the links table with !inner so unlinked rows stay out', () => {
    expect(attachableLinksEmbed('comments')).toBe('comments_links!inner()')
  })

  it('filters that embed by the URL-encoded parent ref', () => {
    expect(attachableAttachedToFilter('comments', 'customers:ALFKI')).toBe(
      'comments_links.attached_to=eq.customers%3AALFKI',
    )
  })

  it('never treats attached_to or is_parent as user-writable fields', () => {
    expect(isAttachableWriteGuardField('attached_to')).toBe(true)
    expect(isAttachableWriteGuardField('is_parent')).toBe(true)
    expect(isAttachableWriteGuardField('body')).toBe(false)
  })

  it('draws attached_to read-only on an existing record, and is_parent never', () => {
    expect(attachableWriteGuardMode('attached_to', 'edit')).toBe('readonly')
    expect(attachableWriteGuardMode('attached_to', 'view')).toBe('readonly')
    expect(attachableWriteGuardMode('attached_to', 'create')).toBeNull()
    expect(attachableWriteGuardMode('is_parent', 'edit')).toBeNull()
    expect(attachableWriteGuardMode('is_parent', 'view')).toBeNull()
    expect(attachableWriteGuardMode('is_parent', 'create')).toBeNull()
  })

  it('reads the canonical ref string, and nothing else, from the RPC', () => {
    expect(canonicalRecordRef('customers:ALFKI')).toBe('customers:ALFKI')
    expect(canonicalRecordRef(null)).toBeNull()
    expect(canonicalRecordRef('')).toBeNull()
    expect(canonicalRecordRef({ p_ref: 'customers:ALFKI' })).toBeNull()
  })
})
