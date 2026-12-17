import type { ReactElement } from 'react'
import { act } from 'react'
import { describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { InputMarkdown } from '../InputMarkdown'
import { InputText } from '../InputText'
import { FormHarness, renderControl } from './harness'
import { SidebarProvider, useSidebar } from '@/components/ui/sidebar'

const findEditor = (name: string) => screen.findByRole('textbox', { name })

function SidebarOpenFlag() {
  const { open } = useSidebar()
  return <span data-testid="sidebar-open">{String(open)}</span>
}

function renderWithSidebar(
  ui: ReactElement,
  options: Parameters<typeof renderControl>[1] = {},
) {
  return render(
    <SidebarProvider defaultOpen={false}>
      <FormHarness {...options}>
        {ui}
        <SidebarOpenFlag />
      </FormHarness>
    </SidebarProvider>,
  )
}

describe('InputMarkdown', () => {
  it('is named by its label and references its description', async () => {
    renderControl(<InputMarkdown name="notes" label="Notes" description="GitHub-style markdown" />)
    const editor = await findEditor('Notes')
    expect(editor).toHaveAccessibleName('Notes')
    expect(editor).toHaveAccessibleDescription('GitHub-style markdown')
  })

  it('updates the value when typing and when the toolbar is clicked', async () => {
    const user = userEvent.setup()
    renderControl(<InputMarkdown name="notes" label="Notes" />)
    const editor = (await findEditor('Notes')) as HTMLTextAreaElement
    await user.click(editor)
    await user.keyboard('hello')
    expect(editor.value).toBe('hello')
    editor.setSelectionRange(0, 5)
    await user.click(screen.getByRole('button', { name: 'Bold' }))
    expect(editor.value).toBe('**hello**')
  })

  it('applies each formatting shortcut, including the shifted ones', async () => {
    const user = userEvent.setup()
    renderControl(<InputMarkdown name="notes" label="Notes" />, { defaultValues: { notes: 'word' } })
    const editor = (await findEditor('Notes')) as HTMLTextAreaElement
    await user.click(editor)

    function chord(code: string, shift = false) {
      editor.setSelectionRange(0, editor.value.length)
      editor.dispatchEvent(
        new KeyboardEvent('keydown', {
          code,
          key: code.startsWith('Key') ? code.slice(3).toLowerCase() : '.',
          ctrlKey: true,
          shiftKey: shift,
          bubbles: true,
          cancelable: true,
        }),
      )
    }

    editor.setSelectionRange(0, 4)
    await user.keyboard('{Control>}b{/Control}')
    expect(editor.value).toBe('**word**')

    editor.value = 'word'
    chord('KeyI')
    expect(editor.value).toContain('_')

    editor.value = 'word'
    chord('KeyE')
    expect(editor.value).toBe('`word`')

    editor.value = 'word'
    chord('KeyK')
    expect(editor.value).toBe('[word](url)')

    editor.value = 'word'
    chord('Period', true)
    expect(editor.value).toMatch(/^> /)

    editor.value = 'word'
    chord('Digit7', true)
    expect(editor.value).toMatch(/^1\. /)

    editor.value = 'word'
    chord('Digit8', true)
    expect(editor.value).toMatch(/^- /)
  })

  it('does not toggle the sidebar or the command palette for Mod+B and Mod+K', async () => {
    const user = userEvent.setup()
    let palette = false
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'k' && (event.metaKey || event.ctrlKey)) palette = true
    }
    document.addEventListener('keydown', onKeyDown)
    try {
      renderWithSidebar(<InputMarkdown name="notes" label="Notes" />, {
        defaultValues: { notes: 'word' },
      })
      const editor = (await findEditor('Notes')) as HTMLTextAreaElement
      await user.click(editor)
      editor.setSelectionRange(0, 4)
      await user.keyboard('{Control>}b{/Control}')
      expect(screen.getByTestId('sidebar-open')).toHaveTextContent('false')
      expect(editor.value).toBe('**word**')
      editor.setSelectionRange(0, editor.value.length)
      await user.keyboard('{Control>}k{/Control}')
      expect(palette).toBe(false)
      expect(editor.value).toContain('](')
    } finally {
      document.removeEventListener('keydown', onKeyDown)
    }
  })

  it('continues a list on Enter, exits an empty item, and leaves Shift+Enter as a newline', async () => {
    const user = userEvent.setup()
    renderControl(<InputMarkdown name="notes" label="Notes" />)
    const editor = (await findEditor('Notes')) as HTMLTextAreaElement
    await user.click(editor)
    await user.keyboard('- item{Enter}')
    expect(editor.value).toBe('- item\n- ')
    await user.keyboard('{Enter}')
    expect(editor.value).toBe('- item\n')

    await user.clear(editor)
    await user.keyboard('- item{Shift>}{Enter}{/Shift}')
    expect(editor.value).toBe('- item\n')
    expect(editor.value.endsWith('\n- ')).toBe(false)
  })

  it('pastes a URL over a selection as a markdown link', async () => {
    const user = userEvent.setup()
    renderControl(<InputMarkdown name="notes" label="Notes" />, { defaultValues: { notes: 'docs' } })
    const editor = (await findEditor('Notes')) as HTMLTextAreaElement
    await user.click(editor)
    editor.setSelectionRange(0, 4)
    await user.paste('https://example.com')
    expect(editor.value).toBe('[docs](https://example.com)')
  })

  it('renders a GFM table, a task list and strikethrough in Preview', async () => {
    const user = userEvent.setup()
    const markdown = [
      '| A | B |',
      '| --- | --- |',
      '| 1 | 2 |',
      '',
      '- [ ] Milk',
      '',
      '~~gone~~',
    ].join('\n')
    renderControl(<InputMarkdown name="notes" label="Notes" />, { defaultValues: { notes: markdown } })
    await findEditor('Notes')
    await user.click(screen.getByRole('tab', { name: 'Preview' }))
    expect(await screen.findByRole('columnheader', { name: 'A' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'B' })).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Task list item' })).toBeDisabled()
    expect(screen.getByText('gone').tagName).toBe('DEL')
  })

  it('shows the empty preview message', async () => {
    const user = userEvent.setup()
    renderControl(<InputMarkdown name="notes" label="Notes" />)
    await findEditor('Notes')
    await user.click(screen.getByRole('tab', { name: 'Preview' }))
    expect(await screen.findByText('Nothing to preview')).toBeInTheDocument()
  })

  it('does not render a javascript: link', async () => {
    const user = userEvent.setup()
    const { container } = renderControl(<InputMarkdown name="notes" label="Notes" />, {
      defaultValues: { notes: '[xss](javascript:alert(1))' },
    })
    await findEditor('Notes')
    await user.click(screen.getByRole('tab', { name: 'Preview' }))
    await screen.findByText('xss')
    expect(container.querySelector('a[href^="javascript"]')).toBeNull()
  })

  it('renders markdown at the same font size as other fields', async () => {
    renderControl(
      <div>
        <InputText name="company" label="Company" />
        <InputMarkdown name="notes" label="Notes" />
      </div>,
      {
        formMode: 'edit',
        defaultValues: { company: 'Alfreds Futterkiste', notes: 'A short note.' },
      },
    )
    expect(await screen.findByText('A short note.')).toBeInTheDocument()
    const markdown = document.querySelector('[data-slot="markdown-view"]') as HTMLElement
    const input = document.querySelector('[data-slot="input"]') as HTMLElement
    expect(markdown).toBeTruthy()
    expect(input).toBeTruthy()
    // Same utilities as ui/input and ui/textarea: 16px on a phone (iOS does
    // not zoom a focused field at 16px) and 14px from the md breakpoint.
    expect(markdown).toHaveClass('text-base', 'md:text-sm')
    expect(getComputedStyle(markdown).fontSize).toBe(getComputedStyle(input).fontSize)
  })

  it('renders the markdown view in view mode', async () => {
    renderControl(<InputMarkdown name="notes" label="Notes" />, {
      formMode: 'view',
      defaultValues: { notes: '# Hello' },
    })
    expect(await screen.findByRole('heading', { name: 'Hello' })).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Write' })).not.toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Preview' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit Notes' })).not.toBeInTheDocument()
  })

  it('renders HTML only when the field is readonly', async () => {
    renderControl(<InputMarkdown name="notes" label="Notes" inputMode="readonly" />, {
      formMode: 'edit',
      defaultValues: { notes: '# Hello' },
    })
    expect(await screen.findByRole('heading', { name: 'Hello' })).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Write' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit Notes' })).not.toBeInTheDocument()
  })

  it('renders HTML only when the field is disabled', async () => {
    renderControl(<InputMarkdown name="notes" label="Notes" inputMode="disabled" />, {
      formMode: 'edit',
      defaultValues: { notes: '# Hello' },
    })
    expect(await screen.findByRole('heading', { name: 'Hello' })).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Write' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit Notes' })).not.toBeInTheDocument()
  })

  it('starts on Write when creating a record', async () => {
    renderControl(<InputMarkdown name="notes" label="Notes" />, {
      formMode: 'create',
      defaultValues: { notes: '# Hello' },
    })
    await findEditor('Notes')
    expect(screen.getByRole('tab', { name: 'Write' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'Preview' })).toHaveAttribute('aria-selected', 'false')
    expect(screen.queryByRole('button', { name: 'Edit Notes' })).not.toBeInTheDocument()
  })

  it('renders markdown on an existing record, with a pencil on the label that opens Write', async () => {
    const user = userEvent.setup()
    renderControl(<InputMarkdown name="notes" label="Notes" />, {
      formMode: 'edit',
      defaultValues: { notes: '# Hello' },
    })
    expect(await screen.findByRole('heading', { name: 'Hello' })).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Write' })).not.toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Preview' })).not.toBeInTheDocument()
    const pencil = screen.getByRole('button', { name: 'Edit Notes' })
    expect(pencil.closest('div')).toContainElement(screen.getByText('Notes'))
    await user.click(pencil)
    expect(await findEditor('Notes')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Write' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('button', { name: 'Bold' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit Notes' })).not.toBeInTheDocument()
  })

  it('places the pencil after the content when the field has no label', async () => {
    const user = userEvent.setup()
    renderControl(<InputMarkdown name="notes" />, {
      formMode: 'edit',
      defaultValues: { notes: '# Hello' },
    })
    expect(await screen.findByRole('heading', { name: 'Hello' })).toBeInTheDocument()
    const pencil = screen.getByRole('button', { name: 'Edit notes' })
    expect(pencil.parentElement).toHaveClass('justify-end')
    await user.click(pencil)
    expect(await screen.findByRole('textbox')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Write' })).toHaveAttribute('aria-selected', 'true')
  })

  it('renders only a hidden input when hidden', () => {
    const { container } = renderControl(
      <InputMarkdown name="notes" label="Notes" inputMode="hidden" />,
      { defaultValues: { notes: 'secret' } },
    )
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    const hidden = container.querySelector('input[type="hidden"]') as HTMLInputElement
    expect(hidden?.value).toBe('secret')
  })

  it('puts Write, Preview and the toolbar on one header row', async () => {
    renderControl(<InputMarkdown name="notes" label="Notes" />)
    await findEditor('Notes')
    const header = document.querySelector('[data-slot="markdown-editor-header"]')
    expect(header).toBeTruthy()
    expect(header).toContainElement(screen.getByRole('tab', { name: 'Write' }))
    expect(header).toContainElement(screen.getByRole('tab', { name: 'Preview' }))
    expect(header).toContainElement(screen.getByRole('button', { name: 'Bold' }))
    expect(header).toHaveClass('flex', 'items-stretch')
    // Form-control hairline, not --border: that token is too light on bg-input
    // and the toolbar would sit on the writing surface with no visible split.
    expect(header).toHaveClass('border-b', 'border-input-border')
    expect(screen.getByRole('tab', { name: 'Write' })).toHaveClass(
      'group-data-horizontal/tabs:after:bottom-[-1px]',
    )
    const user = userEvent.setup()
    await user.click(screen.getByRole('tab', { name: 'Preview' }))
    expect(screen.queryByRole('button', { name: 'Bold' })).not.toBeInTheDocument()
  })

  it('opens markdown links in a new tab', async () => {
    const user = userEvent.setup()
    renderControl(<InputMarkdown name="notes" label="Notes" />, {
      defaultValues: { notes: '[docs](https://example.com)' },
    })
    await findEditor('Notes')
    await user.click(screen.getByRole('tab', { name: 'Preview' }))
    const link = await screen.findByRole('link', { name: 'docs' })
    expect(link).toHaveAttribute('href', 'https://example.com')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('toggles Preview with Mod+Shift+P and returns focus to Write', async () => {
    const user = userEvent.setup()
    renderControl(<InputMarkdown name="notes" label="Notes" />, {
      defaultValues: { notes: 'hello' },
    })
    const editor = await findEditor('Notes')
    await user.click(editor)
    await act(async () => {
      editor.dispatchEvent(
        new KeyboardEvent('keydown', {
          code: 'KeyP',
          key: 'p',
          ctrlKey: true,
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      )
    })
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: 'Preview' })).toHaveAttribute('aria-selected', 'true')
    })
    expect(screen.getByRole('tabpanel', { name: 'Preview' })).toHaveTextContent('hello')
    const root = document.querySelector('[data-slot="markdown-editor"]') as HTMLElement
    await act(async () => {
      root.dispatchEvent(
        new KeyboardEvent('keydown', {
          code: 'KeyP',
          key: 'p',
          ctrlKey: true,
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      )
    })
    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: 'Notes' })).toHaveFocus()
    })
  })
})
