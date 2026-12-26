import { describe, it, expect } from 'vitest'
import { hrefForEmail, hrefForFormat, hrefForUrl } from './formatLink'

describe('hrefForUrl', () => {
  it.each(['https://example.com/path', 'http://example.com', 'ftp://files.example.com/x'])(
    'links %s',
    (value) => {
      expect(hrefForUrl(value)).toBe(value)
    },
  )

  it.each(['', 'not a url', 'example.com', 'javascript:alert(1)', 'data:text/html,<b>x'])(
    'does not link %s',
    (value) => {
      expect(hrefForUrl(value)).toBeUndefined()
    },
  )

  it('ignores non-strings', () => {
    expect(hrefForUrl(undefined)).toBeUndefined()
    expect(hrefForUrl(null)).toBeUndefined()
    expect(hrefForUrl(1)).toBeUndefined()
  })
})

describe('hrefForEmail', () => {
  it('builds a mailto href', () => {
    expect(hrefForEmail('user@example.com')).toBe('mailto:user@example.com')
  })

  it('keeps an IDN address intact', () => {
    expect(hrefForEmail('jörg@müller.de')).toBe('mailto:jörg@müller.de')
  })

  it('accepts a value that is already a mailto href', () => {
    expect(hrefForEmail('mailto:user@example.com')).toBe('mailto:user@example.com')
  })

  it.each(['', 'not-an-email', 'javascript:alert(1)', 'user@example.com\nbcc:evil@x', '<user@example.com>'])(
    'does not link %j',
    (value) => {
      expect(hrefForEmail(value)).toBeUndefined()
    },
  )
})

describe('hrefForFormat', () => {
  it('routes email, url, uri and iri, and ignores other formats', () => {
    expect(hrefForFormat('email', 'a@b.co')).toBe('mailto:a@b.co')
    expect(hrefForFormat('idn-email', 'a@b.co')).toBe('mailto:a@b.co')
    expect(hrefForFormat('url', 'https://example.com')).toBe('https://example.com')
    expect(hrefForFormat('uri', 'https://example.com')).toBe('https://example.com')
    expect(hrefForFormat('iri', 'https://example.com')).toBe('https://example.com')
    expect(hrefForFormat('uri', 'javascript:alert(1)')).toBeUndefined()
    expect(hrefForFormat('text', 'https://example.com')).toBeUndefined()
    expect(hrefForFormat('uri-reference', 'https://example.com')).toBeUndefined()
  })
})
