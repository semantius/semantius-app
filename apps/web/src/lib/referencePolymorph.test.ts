import { describe, expect, it } from 'vitest'
import { parseReferencePolymorph } from './referencePolymorph'

describe('parseReferencePolymorph', () => {
  it('splits entity-name:id on the first colon', () => {
    expect(parseReferencePolymorph('tasks:TASK-5')).toEqual({ entity: 'tasks', id: 'TASK-5' })
    expect(parseReferencePolymorph('modules:1')).toEqual({ entity: 'modules', id: '1' })
    expect(parseReferencePolymorph('entities:modules')).toEqual({ entity: 'entities', id: 'modules' })
  })

  it('keeps extra colons as part of the id', () => {
    expect(parseReferencePolymorph('notes:urn:uuid:abc')).toEqual({
      entity: 'notes',
      id: 'urn:uuid:abc',
    })
  })

  it('rejects empty, missing, or malformed values', () => {
    expect(parseReferencePolymorph('')).toBeNull()
    expect(parseReferencePolymorph(null)).toBeNull()
    expect(parseReferencePolymorph(undefined)).toBeNull()
    expect(parseReferencePolymorph(7)).toBeNull()
    expect(parseReferencePolymorph('nope')).toBeNull()
    expect(parseReferencePolymorph('tasks:')).toBeNull()
    expect(parseReferencePolymorph(':TASK-5')).toBeNull()
    expect(parseReferencePolymorph('1tasks:1')).toBeNull()
    expect(parseReferencePolymorph('Users:1')).toBeNull()
    expect(parseReferencePolymorph('user-roles:1')).toBeNull()
    expect(parseReferencePolymorph('customer_ext:1')).toBeNull()
    expect(parseReferencePolymorph('users: 1')).toBeNull()
  })
})
