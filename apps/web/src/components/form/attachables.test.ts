import { describe, expect, it } from 'vitest'
import {
  attachableAttachedToFilter,
  attachableIsaIdFilter,
  attachableIsaPrefixFilters,
  attachableLinksEmbed,
  attachablesForForm,
  attachableWriteGuardMode,
  canonicalRecordDestination,
  canonicalRecordRef,
  ISA_PREFIX_CATALOG_QUERY,
  isAttachableWriteGuardField,
  recordRef,
  type IsaPrefixCatalogRow,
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

describe('canonicalRecordDestination', () => {
  const destTable = { module_slug: 'hcm', view_permission: 'hcm:read' }

  it('redirects when the canonical entity is not the one in the URL', () => {
    expect(
      canonicalRecordDestination({
        currentEntity: 'tasks',
        canonical: 'onboarding_tasks:ONT-6',
        destTable,
        canViewDest: true,
      }),
    ).toEqual({ module: 'hcm', entity: 'onboarding_tasks', id: 'ONT-6' })
  })

  it('stays when the result is null or this entity', () => {
    expect(
      canonicalRecordDestination({
        currentEntity: 'tasks',
        canonical: null,
        destTable,
        canViewDest: true,
      }),
    ).toBeNull()
    expect(
      canonicalRecordDestination({
        currentEntity: 'tasks',
        canonical: 'tasks:TASK-1',
        destTable,
        canViewDest: true,
      }),
    ).toBeNull()
  })

  it('stays when the destination schema failed or the user cannot open it there', () => {
    expect(
      canonicalRecordDestination({
        currentEntity: 'tasks',
        canonical: 'onboarding_tasks:ONT-6',
        destFailed: true,
        destTable,
        canViewDest: true,
      }),
    ).toBeNull()
    expect(
      canonicalRecordDestination({
        currentEntity: 'tasks',
        canonical: 'onboarding_tasks:ONT-6',
        destTable,
        canViewDest: false,
      }),
    ).toBeNull()
    expect(
      canonicalRecordDestination({
        currentEntity: 'tasks',
        canonical: 'onboarding_tasks:ONT-6',
        destTable: { module_slug: '', view_permission: 'hcm:read' },
        canViewDest: true,
      }),
    ).toBeNull()
  })
})

const CATALOG: IsaPrefixCatalogRow[] = [
  { table_name: 'tasks', id_refentity: null, type_prefix: 'TASK', id_type: 'typenumber' },
  { table_name: 'onboarding_tasks', id_refentity: 'tasks', type_prefix: 'ONT', id_type: 'is_a' },
  { table_name: 'offboarding_tasks', id_refentity: 'tasks', type_prefix: 'OFT', id_type: 'is_a' },
  { table_name: 'comments', id_refentity: null, type_prefix: 'comment', id_type: 'typeid' },
  { table_name: 'review_comments', id_refentity: 'comments', type_prefix: 'review', id_type: 'is_a' },
]

const NESTED_CATALOG: IsaPrefixCatalogRow[] = [
  ...CATALOG,
  { table_name: 'special_ont', id_refentity: 'onboarding_tasks', type_prefix: 'SONT', id_type: 'is_a' },
]

describe('attachable is_a prefix filters', () => {
  it('loads prefixes with the catalog query the panel sends', () => {
    expect(ISA_PREFIX_CATALOG_QUERY).toBe(
      'select=table_name,id_refentity,type_prefix,id_type&type_prefix=neq.',
    )
  })

  it('uses a hyphen wildcard for typenumber and an escaped underscore for typeid', () => {
    expect(attachableIsaIdFilter('id', 'ONT', 'typenumber')).toBe('id=not.like.ONT-*')
    expect(attachableIsaIdFilter('id', 'review', 'typeid')).toBe('id=not.like.review%5C_*')
    expect(attachableIsaIdFilter('task_id', 'ONT', 'typenumber')).toBe('task_id=not.like.ONT-*')
  })

  it('excludes onboarding prefixes from the tasks tab when both are tabs', () => {
    expect(
      attachableIsaPrefixFilters('tasks', ['tasks', 'onboarding_tasks'], CATALOG),
    ).toEqual(['id=not.like.ONT-*'])
  })

  it('excludes a nested is_a of onboarding_tasks from that tab, and both from tasks', () => {
    expect(
      attachableIsaPrefixFilters(
        'onboarding_tasks',
        ['onboarding_tasks', 'special_ont'],
        NESTED_CATALOG,
      ),
    ).toEqual(['id=not.like.SONT-*'])
    expect(
      attachableIsaPrefixFilters('tasks', ['tasks', 'onboarding_tasks'], NESTED_CATALOG),
    ).toEqual(['id=not.like.ONT-*', 'id=not.like.SONT-*'])
  })

  it('adds no filter when tasks is the only tab, even if other is_a entities exist', () => {
    expect(attachableIsaPrefixFilters('tasks', ['tasks'], CATALOG)).toEqual([])
    expect(attachableIsaPrefixFilters('tasks', ['comments', 'files', 'tasks'], CATALOG)).toEqual([])
  })

  it('uses the escaped typeid filter for an is_a of comments', () => {
    expect(
      attachableIsaPrefixFilters('comments', ['comments', 'review_comments'], CATALOG),
    ).toEqual(['id=not.like.review%5C_*'])
  })

  it('does not exclude an is_a that is not among the other tabs', () => {
    expect(
      attachableIsaPrefixFilters('tasks', ['tasks', 'onboarding_tasks'], CATALOG),
    ).not.toContain('id=not.like.OFT-*')
  })
})
