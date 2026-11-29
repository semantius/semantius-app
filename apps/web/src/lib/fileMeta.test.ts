import { describe, it, expect } from 'vitest'
import { bytesToBase64 } from './fileEncoding'
import {
  FILE_GRID_NAME_MAX_CHARS,
  fileMetaFromFile,
  fileMetaGridLabel,
  fileMetaName,
  hasPendingContent,
  isEmptyFileMeta,
  isPersistedFileMeta,
  parseFileMeta,
} from './fileMeta'

const PENDING = {
  content: bytesToBase64(new Uint8Array([0x48, 0x69])),
  file_name: 'note.txt',
  content_type: 'text/plain',
  size: 2,
}

const PERSISTED = {
  file_name: 'report.pdf',
  content_type: 'application/pdf',
  size: 52133,
}

describe('parseFileMeta', () => {
  it('reads an object as-is', () => {
    expect(parseFileMeta(PERSISTED)).toEqual(PERSISTED)
  })

  it('parses JSON text the way a jsonb-as-text column would arrive', () => {
    expect(parseFileMeta(JSON.stringify(PERSISTED))).toEqual(PERSISTED)
  })

  it.each([null, undefined, '', '  ', 42, true, [], 'not json'])('rejects %p', (value) => {
    expect(parseFileMeta(value)).toBeUndefined()
  })
})

describe('empty / persisted / pending', () => {
  it('treats {} as empty, which is the column default', () => {
    expect(isEmptyFileMeta({})).toBe(true)
    expect(isPersistedFileMeta({})).toBe(false)
    expect(hasPendingContent({})).toBe(false)
  })

  it('treats a stored file as persisted, not empty and not pending', () => {
    expect(isEmptyFileMeta(PERSISTED)).toBe(false)
    expect(isPersistedFileMeta(PERSISTED)).toBe(true)
    expect(hasPendingContent(PERSISTED)).toBe(false)
  })

  it('treats a just-chosen file as pending, not persisted', () => {
    expect(isEmptyFileMeta(PENDING)).toBe(false)
    expect(isPersistedFileMeta(PENDING)).toBe(false)
    expect(hasPendingContent(PENDING)).toBe(true)
  })

  it('does not treat a name-only object as empty', () => {
    expect(isPersistedFileMeta({ file_name: 'a.png' })).toBe(true)
    expect(isEmptyFileMeta({ file_name: 'a.png' })).toBe(false)
  })
})

describe('fileMetaName', () => {
  it('prefers file_name and falls back when it is missing or blank', () => {
    expect(fileMetaName(PERSISTED)).toBe('report.pdf')
    expect(fileMetaName({ file_name: '  ' }, 'attachment')).toBe('attachment')
    expect(fileMetaName(undefined, 'attachment')).toBe('attachment')
  })
})

describe('fileMetaGridLabel', () => {
  it('keeps a name that already fits the grid cell', () => {
    expect(fileMetaGridLabel('report.pdf')).toBe('report.pdf')
    expect(fileMetaGridLabel('123456789012345')).toBe('123456789012345')
    expect(fileMetaGridLabel('123456789012345').length).toBe(FILE_GRID_NAME_MAX_CHARS)
  })

  it('cuts a long name to 15 characters plus an ellipsis', () => {
    expect(
      fileMetaGridLabel(
        'is there a problem with tanstack form where validation on blur causes submit needs to be clicked twice.md',
      ),
    ).toBe('is there a prob…')
  })
})

describe('fileMetaFromFile', () => {
  it('encodes the bytes as base64 and copies the browser file fields', () => {
    const bytes = new Uint8Array([0x48, 0x69])
    expect(fileMetaFromFile({ name: 'note.txt', type: 'text/plain' }, bytes)).toEqual(PENDING)
  })

  it('omits an empty content_type rather than sending a blank one', () => {
    const bytes = new Uint8Array([1])
    expect(fileMetaFromFile({ name: 'blob.bin', type: '' }, bytes)).toEqual({
      content: bytesToBase64(bytes),
      file_name: 'blob.bin',
      size: 1,
    })
  })
})
