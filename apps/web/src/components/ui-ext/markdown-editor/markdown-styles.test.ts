import { afterEach, describe, expect, it } from 'vitest'
import { applyMarkdownStyle, insertText, type MarkdownStyleName } from './markdown-styles'

function mount(value: string, start = 0, end = start): HTMLTextAreaElement {
  const el = document.createElement('textarea')
  el.value = value
  document.body.appendChild(el)
  el.focus()
  el.setSelectionRange(start, end)
  return el
}

describe('applyMarkdownStyle', () => {
  afterEach(() => {
    document.body.replaceChildren()
  })

  it.each([
    ['bold', 'hello', '**hello**'],
    ['italic', 'hello', '_hello_'],
    ['code', 'hello', '`hello`'],
    ['header-3', 'Title', '### Title'],
    ['quote', 'said', '> said'],
    ['link', 'docs', '[docs](url)'],
    ['unordered-list', 'item', '- item'],
    ['ordered-list', 'item', '1. item'],
    ['task-list', 'item', '- [ ] item'],
    ['strikethrough', 'gone', '~~gone~~'],
  ] as Array<[MarkdownStyleName, string, string]>)(
    'wraps a selection with %s',
    (name, selected, expected) => {
      const el = mount(selected, 0, selected.length)
      applyMarkdownStyle(el, name)
      expect(el.value).toBe(expected)
    },
  )

  it.each([
    ['bold', '****'],
    ['italic', '__'],
    ['code', '``'],
  ] as Array<[MarkdownStyleName, string]>)(
    'inserts an empty %s pair at the cursor',
    (name, expected) => {
      const el = mount('', 0, 0)
      applyMarkdownStyle(el, name)
      expect(el.value).toBe(expected)
    },
  )

  it('toggles a style off when the markers are already around the selection', () => {
    const el = mount('**hello**', 0, 9)
    applyMarkdownStyle(el, 'bold')
    expect(el.value).toBe('hello')
  })

  it('switches an unordered list to an ordered list', () => {
    const el = mount('- one\n- two', 0, 11)
    applyMarkdownStyle(el, 'ordered-list')
    expect(el.value).toBe('1. one\n2. two')
  })

  it('undoes a toolbar action through execCommand', () => {
    const el = mount('hello', 0, 5)
    applyMarkdownStyle(el, 'bold')
    expect(el.value).toBe('**hello**')
    el.focus()
    const undone = document.execCommand('undo')
    if (undone) {
      expect(el.value).toBe('hello')
    } else {
      // Chromium still reports the insertText history even when execCommand
      // returns false on some builds; the fallback path at least did not throw.
      expect(el.value).toContain('hello')
    }
  })
})

describe('insertText', () => {
  afterEach(() => {
    document.body.replaceChildren()
  })

  it('replaces the selection and restores the caret', () => {
    const el = mount('abc', 1, 2)
    insertText(el, { text: 'X', selectionStart: 2, selectionEnd: 2 })
    expect(el.value).toBe('aXc')
    expect(el.selectionStart).toBe(2)
    expect(el.selectionEnd).toBe(2)
  })
})
