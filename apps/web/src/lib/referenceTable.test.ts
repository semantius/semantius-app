import { describe, expect, it } from 'vitest'
import { parseReferenceTable, referenceSearchFilterQuery } from './referenceTable'

describe('parseReferenceTable', () => {
  it('reads a bare table name', () => {
    expect(parseReferenceTable('users')).toEqual({ table: 'users' })
    expect(parseReferenceTable('product_categories')).toEqual({ table: 'product_categories' })
  })

  it('splits table:filter on the first colon', () => {
    expect(parseReferenceTable('users:is_active_user')).toEqual({
      table: 'users',
      filter: 'is_active_user',
    })
  })

  it('rejects empty, missing, or malformed values', () => {
    expect(parseReferenceTable('')).toBeNull()
    expect(parseReferenceTable(null)).toBeNull()
    expect(parseReferenceTable(undefined)).toBeNull()
    expect(parseReferenceTable(7)).toBeNull()
    expect(parseReferenceTable('Users')).toBeNull()
    expect(parseReferenceTable('user-roles')).toBeNull()
    expect(parseReferenceTable('users:')).toBeNull()
    expect(parseReferenceTable(':is_active_user')).toBeNull()
    expect(parseReferenceTable('users:IsActive')).toBeNull()
    expect(parseReferenceTable('users:is_active_user:extra')).toBeNull()
    expect(parseReferenceTable('users: is_active_user')).toBeNull()
  })
})

describe('referenceSearchFilterQuery', () => {
  it('is the PostgREST eq.true clause, and empty when there is no filter', () => {
    expect(referenceSearchFilterQuery('is_active_user')).toBe('is_active_user=eq.true')
    expect(referenceSearchFilterQuery(undefined)).toBe('')
  })
})
