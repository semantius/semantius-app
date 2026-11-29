import { describe, it, expect } from 'vitest'
import { fileDownloadTarget, prefixSignedFileUrl } from './fileUrl'

const SIGNED =
  '/rpc/get_file?entity=test&id=tst_01m8kmjw3rf859j1rmzyqvr9by&field=photo&v=abc&expires=1&kid=1&sig=def'

describe('fileDownloadTarget', () => {
  it('reads entity, id and field from persisted file metadata', () => {
    expect(
      fileDownloadTarget({
        entity: 'test',
        id: 'tst_01m8kmjw3rf859j1rmzyqvr9by',
        field: 'photo',
        file_name: 'note.md',
        size: 7314,
      }),
    ).toEqual({
      entity: 'test',
      id: 'tst_01m8kmjw3rf859j1rmzyqvr9by',
      field: 'photo',
    })
  })

  it('is absent for a just-chosen file that has no storage id', () => {
    expect(fileDownloadTarget({ file_name: 'note.txt', content: 'SGk=', size: 2 })).toBeUndefined()
    expect(fileDownloadTarget({ file_name: 'note.txt' })).toBeUndefined()
    expect(fileDownloadTarget(undefined)).toBeUndefined()
  })
})

describe('prefixSignedFileUrl', () => {
  it('prefixes a cloud tenant with the files host', () => {
    expect(prefixSignedFileUrl(SIGNED, { cloud: true, tenantName: 'acme' })).toBe(
      `https://acme.semantius.cloud/files${SIGNED}`,
    )
  })

  it('prefixes self-hosted with the PostgREST API base', () => {
    expect(prefixSignedFileUrl(SIGNED, { cloud: false, apiBaseUrl: 'https://db.example.com/rest/v1' })).toBe(
      `https://db.example.com/rest/v1${SIGNED}`,
    )
  })

  it('does not double a leading slash when the API base already has a trailing one', () => {
    expect(prefixSignedFileUrl(SIGNED, { cloud: false, apiBaseUrl: 'https://db.example.com/' })).toBe(
      `https://db.example.com${SIGNED}`,
    )
  })
})
