import { describe, expect, it } from 'vitest'
import { applyMultiReferenceWrites, sameKeyList } from './multiReferenceWrite'

describe('sameKeyList', () => {
  it('treats order as irrelevant and empty as empty', () => {
    expect(sameKeyList(['a', 'b'], ['b', 'a'])).toBe(true)
    expect(sameKeyList([], undefined)).toBe(true)
    expect(sameKeyList(null, [])).toBe(true)
    expect(sameKeyList(['a'], [])).toBe(false)
    expect(sameKeyList(['a', 'a'], ['a'])).toBe(false)
  })

  it('compares numeric keys as the strings they become', () => {
    expect(sameKeyList([1, 2], ['1', '2'])).toBe(true)
  })
})

describe('applyMultiReferenceWrites', () => {
  const properties = {
    title: { format: 'text' },
    attachables: { format: 'multi-reference' },
  }

  it('omits the stored field and does not write _set when the list is unchanged', () => {
    const body: Record<string, unknown> = { title: 'Entity', attachables: ['comments', 'files'] }
    applyMultiReferenceWrites(body, properties, { attachables: ['files', 'comments'] })
    expect(body).toEqual({ title: 'Entity' })
  })

  it('posts the replacement list on {field}_set when the list changed', () => {
    const body: Record<string, unknown> = { title: 'Entity', attachables: ['tasks'] }
    applyMultiReferenceWrites(body, properties, { attachables: ['comments'] })
    expect(body).toEqual({ title: 'Entity', attachables_set: ['tasks'] })
    expect(body).not.toHaveProperty('attachables')
  })

  it('posts an empty _set when the list was cleared', () => {
    const body: Record<string, unknown> = { attachables: [] }
    applyMultiReferenceWrites(body, properties, { attachables: ['comments'] })
    expect(body).toEqual({ attachables_set: [] })
  })

  it('leaves a field that was not sent (disabled) out of the body', () => {
    const body: Record<string, unknown> = { title: 'Entity' }
    applyMultiReferenceWrites(body, properties, { attachables: ['comments'] })
    expect(body).toEqual({ title: 'Entity' })
  })
})
