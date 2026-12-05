import { describe, expect, it } from 'vitest'
import { parseReferenceTable, referenceLookupUrl, referenceSearchFilterQuery, referenceSearchUrl } from './referenceTable'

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

describe('referenceLookupUrl / referenceSearchUrl', () => {
  it('looks up a stored key without the search filter', () => {
    expect(referenceLookupUrl('entities', 'table_name')).toBe('/entities?table_name=eq.${id}')
  })

  it('searches with the optional boolean filter and leaves ${query} for the fetcher', () => {
    expect(referenceSearchUrl('entities', 'table_name', 'singular_label', 'is_attachable')).toBe(
      '/entities?select=table_name,singular_label&limit=21&offset=0&order=table_name.desc&is_attachable=eq.true&search_vector=wfts(simple).${query}',
    )
    expect(referenceSearchUrl('permissions', 'id', 'label')).toBe(
      '/permissions?select=id,label&limit=21&offset=0&order=id.desc&search_vector=wfts(simple).${query}',
    )
  })
})
