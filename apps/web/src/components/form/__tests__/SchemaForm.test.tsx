import { Component, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SchemaForm } from '../SchemaForm'
import type { SchemaObject } from 'ajv'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ProtectedRoute } from '@/components/ProtectedRoute'
import { setRuleUser } from '@/lib/ruleContext'
import { AppHarness, bootApp } from '@/test/appHarness'
import { db } from '@/test/moduleFixture'
import { testToken } from '@/test/session'
import { callRpc } from '@/lib/apiClient'
import { disableCollector } from '@/i18n/missing'
import type { EntityMetadata } from '@/types/metadata'

describe('SchemaForm', () => {
  const basicSchema: SchemaObject = {
    type: 'object',
    properties: {
      name: {
        type: 'string', format: 'text',
        title: 'Name',
        inputMode: 'required',
        description: 'Your full name',
      },
      email: {
        type: 'string',
        format: 'email',
        title: 'Email',
        inputMode: 'required',
      },
      age: {
        type: 'integer', format: 'int32',
        title: 'Age',
      },
    },
  }

  describe('Rendering', () => {
    it('should render all form fields from schema', () => {
      render(<SchemaForm schema={basicSchema} />)

      expect(screen.getByLabelText(/name/i)).toBeInTheDocument()
      expect(screen.getByLabelText(/email/i)).toBeInTheDocument()
      expect(screen.getByLabelText(/age/i)).toBeInTheDocument()
    })

    it('should mark required fields with asterisk', () => {
      render(<SchemaForm schema={basicSchema} />)

      // Check that asterisks are present for required fields
      const asterisks = screen.getAllByText('*')
      expect(asterisks.length).toBeGreaterThanOrEqual(2) // At least 2 required fields
    })

    it('should display field descriptions', () => {
      render(<SchemaForm schema={basicSchema} />)

      expect(screen.getByText('Your full name')).toBeInTheDocument()
    })

    it('should render submit and reset buttons', () => {
      render(<SchemaForm schema={basicSchema} />)

      expect(screen.getByRole('button', { name: /submit/i })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /reset/i })).toBeInTheDocument()
    })
  })

  describe('Field-Level Validation (onSubmit)', () => {
    it('should validate required field on submit', async () => {
      const user = userEvent.setup()
      render(<SchemaForm schema={basicSchema} />)

      const nameInput = screen.getByLabelText(/name/i)
      const submitButton = screen.getByRole('button', { name: /submit/i })
      
      // Leave field empty and submit
      await user.click(submitButton)

      await waitFor(() => {
        // Both name and email are empty, so both show "must not be empty"
        const errors = screen.getAllByText(/must not be empty/i)
        expect(errors.length).toBeGreaterThanOrEqual(1)
        expect(nameInput).toHaveAttribute('aria-invalid', 'true')
      })
    })

    it('should validate email format on submit', async () => {
      const user = userEvent.setup()
      render(<SchemaForm schema={basicSchema} />)

      const nameInput = screen.getByLabelText(/name/i)
      const emailInput = screen.getByLabelText(/email/i)
      const submitButton = screen.getByRole('button', { name: /submit/i })
      
      // Fill name (required) and enter clearly invalid email, then submit
      await user.type(nameInput, 'John Doe')
      await user.type(emailInput, 'notanemail')  // No @ symbol - clearly invalid
      await user.click(submitButton)

      await waitFor(() => {
        // Email validation should fail
        expect(screen.getByText('Enter an email address (for example name@example.com)')).toBeInTheDocument()
        expect(emailInput).toHaveAttribute('aria-invalid', 'true')
      })
    })

    it('says what to enter for a format error, and keeps the validator’s sentence otherwise', async () => {
      const user = userEvent.setup()
      const field = (format: string, title: string): SchemaObject => ({ type: 'string', format, title })
      render(
        <SchemaForm
          schema={{
            type: 'object',
            properties: {
              homepage: field('url', 'Homepage'),
              mail: field('email', 'Mail'),
              key: field('uuid', 'Key'),
              v4: field('ipv4', 'Address v4'),
              host: field('hostname', 'Host'),
              // No message of its own: Ajv's sentence stays.
              v6: field('ipv6', 'Address v6'),
            },
          }}
          initialValue={{
            // The usual mistake for a url: no scheme.
            homepage: 'example.com',
            mail: 'notanemail',
            key: 'not-a-uuid',
            v4: '999.1.1.1',
            host: 'not a host',
            v6: 'not-an-ip',
          }}
        />,
      )

      await user.click(screen.getByRole('button', { name: /submit/i }))

      await waitFor(() => {
        for (const message of [
          'Enter a web address starting with https:// (for example https://example.com)',
          'Enter an email address (for example name@example.com)',
          'Enter a UUID (for example 123e4567-e89b-12d3-a456-426614174000)',
          'Enter an IPv4 address (for example 192.168.0.1)',
          'Enter a host name (for example example.com)',
          'must match format "ipv6"',
        ]) {
          expect(screen.getByText(message)).toBeInTheDocument()
        }
      })
    })

    it('should submit successfully after fixing validation errors', async () => {
      const user = userEvent.setup()
      const onSubmit = vi.fn()
      render(<SchemaForm schema={basicSchema} onSubmit={onSubmit} />)

      const nameInput = screen.getByLabelText(/name/i)
      const submitButton = screen.getByRole('button', { name: /submit/i })
      
      // Trigger error by submitting empty form
      await user.click(submitButton)
      await waitFor(() => {
        expect(nameInput).toHaveAttribute('aria-invalid', 'true')
        // Multiple fields empty, so multiple errors
        const errors = screen.getAllByText(/must not be empty/i)
        expect(errors.length).toBeGreaterThanOrEqual(1)
      })

      // Fix the errors. These two use fireEvent.change rather than user.type,
      // and the reason is the APP, not the test environment: the empty submit
      // above scheduled SchemaForm's own setTimeout(100) "scroll and focus the
      // first error" (SchemaForm.tsx ~404 and ~471), which fires mid-typing and
      // steals focus — "John Doe" arrives as "J". A real user hits the same
      // race; typing is just faster here. One synchronous change event is
      // immune to it. The alternative is to wait out that timer first, which
      // would test the wait rather than the recovery.
      const emailInput = screen.getByLabelText(/email/i)
      fireEvent.change(nameInput, { target: { value: 'John Doe' } })
      fireEvent.change(emailInput, { target: { value: 'john@example.com' } })
      
      // Submit again - should work on first click
      await user.click(submitButton)

      await waitFor(() => {
        // Form should submit successfully
        expect(onSubmit).toHaveBeenCalledWith(
          expect.objectContaining({
            name: 'John Doe',
            email: 'john@example.com'
          })
        )
      })
    })
  })

  describe('Form-Level Validation (onSubmit)', () => {
    it('should show all validation errors on submit', async () => {
      const user = userEvent.setup()
      const onSubmit = vi.fn()
      render(<SchemaForm schema={basicSchema} onSubmit={onSubmit} />)

      const submitButton = screen.getByRole('button', { name: /submit/i })
      await user.click(submitButton)

      await waitFor(() => {
        // Should show errors for required fields
        expect(screen.getAllByText(/must not be empty/i).length).toBeGreaterThan(0)
      })

      // Should not call onSubmit with invalid data
      expect(onSubmit).not.toHaveBeenCalled()
    })

    it('should call onSubmit with valid data', async () => {
      const user = userEvent.setup()
      const onSubmit = vi.fn()
      render(<SchemaForm schema={basicSchema} onSubmit={onSubmit} />)

      // Fill in required fields. Both typed for real: nothing has scheduled the
      // focus-stealing timer in this test, and the '@' drift that once forced
      // fireEvent.change here was a jsdom + userEvent bug that a real Chromium
      // does not have.
      const nameInput = screen.getByLabelText(/name/i)
      const emailInput = screen.getByLabelText(/email/i)
      await user.clear(nameInput)
      await user.type(nameInput, 'John Doe')
      await user.type(emailInput, 'john@example.com')

      const submitButton = screen.getByRole('button', { name: /submit/i })
      await user.click(submitButton)

      await waitFor(() => {
        expect(onSubmit).toHaveBeenCalledWith(
          expect.objectContaining({
            name: 'John Doe',
            email: 'john@example.com',
          })
        )
      })
    })

    it('calls onAfterSubmit after a valid onSubmit settles', async () => {
      const user = userEvent.setup()
      const onSubmit = vi.fn()
      const onAfterSubmit = vi.fn()
      render(<SchemaForm schema={basicSchema} onSubmit={onSubmit} onAfterSubmit={onAfterSubmit} />)

      await user.type(screen.getByLabelText(/name/i), 'John Doe')
      await user.type(screen.getByLabelText(/email/i), 'john@example.com')
      await user.click(screen.getByRole('button', { name: /submit/i }))

      await waitFor(() => expect(onAfterSubmit).toHaveBeenCalledTimes(1))
      expect(onSubmit).toHaveBeenCalled()
    })

    it('does not call onAfterSubmit when validation fails', async () => {
      const user = userEvent.setup()
      const onAfterSubmit = vi.fn()
      render(<SchemaForm schema={basicSchema} onSubmit={vi.fn()} onAfterSubmit={onAfterSubmit} />)

      await user.click(screen.getByRole('button', { name: /submit/i }))
      await waitFor(() => expect(screen.getAllByText(/must not be empty/i).length).toBeGreaterThan(0))
      expect(onAfterSubmit).not.toHaveBeenCalled()
    })

    it('does not call onAfterSubmit when onSubmit throws', async () => {
      const user = userEvent.setup()
      const onAfterSubmit = vi.fn()
      render(
        <SchemaForm
          schema={basicSchema}
          onSubmit={() => {
            throw new Error('save failed')
          }}
          onAfterSubmit={onAfterSubmit}
        />,
      )

      await user.type(screen.getByLabelText(/name/i), 'John Doe')
      await user.type(screen.getByLabelText(/email/i), 'john@example.com')
      await user.click(screen.getByRole('button', { name: /submit/i }))

      await waitFor(() => expect(screen.getByRole('button', { name: /submit/i })).toBeEnabled())
      expect(onAfterSubmit).not.toHaveBeenCalled()
    })

    it('waits for an async onSubmit before calling onAfterSubmit', async () => {
      const user = userEvent.setup()
      let finish: () => void
      const pending = new Promise<void>((resolve) => {
        finish = resolve
      })
      const order: string[] = []
      render(
        <SchemaForm
          schema={basicSchema}
          onSubmit={async () => {
            order.push('submit')
            await pending
            order.push('submitted')
          }}
          onAfterSubmit={() => {
            order.push('after')
          }}
        />,
      )

      await user.type(screen.getByLabelText(/name/i), 'John Doe')
      await user.type(screen.getByLabelText(/email/i), 'john@example.com')
      await user.click(screen.getByRole('button', { name: /submit/i }))

      await waitFor(() => expect(order).toEqual(['submit']))
      finish!()
      await waitFor(() => expect(order).toEqual(['submit', 'submitted', 'after']))
    })
  })

  describe('Default Values', () => {
    it('should generate default values from schema', () => {
      const schemaWithDefaults: SchemaObject = {
        type: 'object',
        properties: {
          name: { type: 'string', format: 'text', default: 'Default Name' },
        },
      }

      render(<SchemaForm schema={schemaWithDefaults} />)

      expect(screen.getByDisplayValue('Default Name')).toBeInTheDocument()
    })

    it('should use provided initialValue over schema defaults', () => {
      const schemaWithDefaults: SchemaObject = {
        type: 'object',
        properties: {
          name: { type: 'string', format: 'text', default: 'Default Name' },
        },
      }

      render(
        <SchemaForm
          schema={schemaWithDefaults}
          initialValue={{ name: 'Provided Name' }}
        />
      )

      expect(screen.getByDisplayValue('Provided Name')).toBeInTheDocument()
      expect(screen.queryByDisplayValue('Default Name')).not.toBeInTheDocument()
    })
  })

  describe('Control Mapping', () => {
    it('should use EmailInput for email format', () => {
      render(<SchemaForm schema={basicSchema} />)

      // InputEmail is type="text" with inputMode="email" — it serves idn-email
      // too, and type="email" rejects a non-ASCII local part. See its own test.
      const emailInput = screen.getByLabelText(/email/i)
      expect(emailInput).toHaveAttribute('type', 'text')
      expect(emailInput).toHaveAttribute('inputmode', 'email')
    })

    it('should use NumberInput for integer type', () => {
      render(<SchemaForm schema={basicSchema} />)

      const ageInput = screen.getByLabelText(/age/i)
      // The integer control is react-number-format based: a TEXT input whose
      // numeric intent is carried by inputMode. precision 0 (integer) => numeric.
      expect(ageInput).toHaveAttribute('type', 'text')
      expect(ageInput).toHaveAttribute('inputmode', 'numeric')
    })

    it('should use TextareaInput for multiline format', () => {
      const schemaWithMultiline: SchemaObject = {
        type: 'object',
        properties: {
          bio: { format: 'multiline', title: 'Bio' },
        },
      }

      render(<SchemaForm schema={schemaWithMultiline} />)

      const textarea = screen.getByLabelText(/bio/i)
      expect(textarea.tagName).toBe('TEXTAREA')
    })

    // `text` is a single-line input — it maps to InputText, same as `string`
    // (see controls.ts). The multiline textarea format is `multiline`, above.
    it('should use a single-line input for text format', () => {
      const schemaWithText: SchemaObject = {
        type: 'object',
        properties: {
          bio: { format: 'text', title: 'Bio' },
        },
      }

      render(<SchemaForm schema={schemaWithText} />)

      const input = screen.getByLabelText(/bio/i)
      expect(input.tagName).toBe('INPUT')
    })

    it('should use the color picker for color format', () => {
      render(
        <SchemaForm
          schema={{
            type: 'object',
            properties: {
              logo_color: { type: 'string', format: 'color', title: 'Logo Color' },
            },
          }}
        />,
      )

      const trigger = screen.getByRole('combobox', { name: /Logo Color/ })
      expect(trigger.tagName).toBe('BUTTON')
      expect(trigger).toHaveTextContent('No color')
    })

    it('should use a file picker for file format', () => {
      render(
        <SchemaForm
          schema={{
            type: 'object',
            properties: {
              attachment: { format: 'file', title: 'Attachment' },
            },
          }}
        />,
      )

      expect(screen.getByText('No file')).toBeInTheDocument()
      expect(document.getElementById('attachment')?.tagName).toBe('BUTTON')
    })
  })

  describe('Reset Functionality', () => {
    it('should reset form to initial values', async () => {
      const user = userEvent.setup()
      render(<SchemaForm schema={basicSchema} />)

      const nameInput = screen.getByLabelText(/name/i) as HTMLInputElement
      
      // Enter value
      await user.type(nameInput, 'John Doe')
      expect(nameInput.value).toBe('John Doe')

      // Reset
      const resetButton = screen.getByRole('button', { name: /reset/i })
      await user.click(resetButton)

      await waitFor(() => {
        expect(nameInput.value).toBe('')
      })
    })
  })

  describe('FormMode Functionality', () => {
    it('should make all fields appear disabled when formMode is view', () => {
      render(<SchemaForm schema={basicSchema} formMode="view" />)

      const nameInput = screen.getByLabelText(/name/i)
      const emailInput = screen.getByLabelText(/email/i)
      const ageInput = screen.getByLabelText(/age/i)

      // Check that all inputs are visually disabled
      expect(nameInput).toBeDisabled()
      expect(emailInput).toBeDisabled()
      expect(ageInput).toBeDisabled()
    })

    it('makes email and url values themselves the link while the form is editable', () => {
      render(
        <SchemaForm
          schema={{
            type: 'object',
            properties: {
              mail: { type: 'string', format: 'email', title: 'Mail' },
              homepage: { type: 'string', format: 'url', title: 'Homepage' },
              site: { type: 'string', format: 'uri', title: 'Site' },
            },
          }}
          initialValue={{
            mail: 'ada@example.com',
            homepage: 'https://example.com',
            site: 'https://uri.example',
          }}
        />,
      )
      expect(screen.getByRole('link', { name: 'ada@example.com' })).toHaveAttribute(
        'href',
        'mailto:ada@example.com',
      )
      expect(screen.getByRole('link', { name: 'https://example.com' })).toHaveAttribute(
        'href',
        'https://example.com',
      )
      expect(screen.getByRole('link', { name: 'https://uri.example' })).toHaveAttribute(
        'href',
        'https://uri.example',
      )
    })

    it('makes email and url values themselves the link in view mode', () => {
      render(
        <SchemaForm
          schema={{
            type: 'object',
            properties: {
              mail: { type: 'string', format: 'email', title: 'Mail' },
              homepage: { type: 'string', format: 'url', title: 'Homepage' },
              site: { type: 'string', format: 'uri', title: 'Site' },
            },
          }}
          formMode="view"
          initialValue={{
            mail: 'ada@example.com',
            homepage: 'https://example.com',
            site: 'https://uri.example',
          }}
        />,
      )
      const mail = screen.getByRole('link', { name: 'ada@example.com' })
      expect(mail).toHaveAttribute('href', 'mailto:ada@example.com')
      expect(mail).toHaveAttribute('target', '_blank')
      const site = screen.getByRole('link', { name: 'https://example.com' })
      expect(site).toHaveAttribute('href', 'https://example.com')
      expect(site).toHaveAttribute('target', '_blank')
      const uri = screen.getByRole('link', { name: 'https://uri.example' })
      expect(uri).toHaveAttribute('href', 'https://uri.example')
      expect(uri).toHaveAttribute('target', '_blank')
    })

    it('should include readonly field values when form has field-level readonly', async () => {
      const user = userEvent.setup()
      const onSubmit = vi.fn()
      
      const schemaWithReadonly: SchemaObject = {
        type: 'object',
        properties: {
          name: { type: 'string', format: 'text', title: 'Name', inputMode: 'readonly' },
          email: { type: 'string', format: 'email', title: 'Email' },
        },
      }
      
      const initialData = {
        name: 'John Doe',
        email: 'john@example.com',
      }
      
      const { container } = render(
        <SchemaForm 
          schema={schemaWithReadonly} 
          initialValue={initialData}
          onSubmit={onSubmit}
        />
      )

      // Verify hidden input exists for readonly name field
      const hiddenNameInput = container.querySelector('input[type="hidden"][name="name"]') as HTMLInputElement
      expect(hiddenNameInput).toBeInTheDocument()
      expect(hiddenNameInput?.value).toBe('John Doe')
      
      // Submit the form
      const submitButton = screen.getByRole('button', { name: /submit/i })
      await user.clear(screen.getByLabelText(/email/i))
      await user.type(screen.getByLabelText(/email/i), 'updated@example.com')
      await user.click(submitButton)

      // Should include readonly name field value via hidden input
      await waitFor(() => {
        expect(onSubmit).toHaveBeenCalledWith(
          expect.objectContaining({
            name: 'John Doe',
            email: 'updated@example.com',
          })
        )
      })
    })

    it('should NOT include disabled field values in form submission', async () => {
      const schemaWithDisabled: SchemaObject = {
        type: 'object',
        properties: {
          name: { type: 'string', format: 'text', title: 'Name', inputMode: 'required' },
          email: { type: 'string', format: 'email', title: 'Email', inputMode: 'disabled' },
        },
      }

      const user = userEvent.setup()
      const onSubmit = vi.fn()
      
      const initialData = {
        name: 'John Doe',
        email: 'disabled@example.com',
      }
      
      render(
        <SchemaForm 
          schema={schemaWithDisabled} 
          initialValue={initialData}
          onSubmit={onSubmit}
        />
      )

      const submitButton = screen.getByRole('button', { name: /submit/i })
      await user.click(submitButton)

      // Disabled field should NOT have a hidden input (no value in submission)
      const hiddenInputs = document.querySelectorAll('input[type="hidden"][name="email"]')
      expect(hiddenInputs.length).toBe(0)

      // Should include name but disabled email field should follow standard form behavior
      await waitFor(() => {
        expect(onSubmit).toHaveBeenCalled()
      })
    })

    it('should allow editing when formMode is edit (default)', () => {
      render(<SchemaForm schema={basicSchema} formMode="edit" />)

      const nameInput = screen.getByLabelText(/name/i)
      
      // Should not be disabled
      expect(nameInput).not.toBeDisabled()
    })

    it('should respect field-level readonly even when formMode is edit', () => {
      const schemaWithReadonly: SchemaObject = {
        type: 'object',
        properties: {
          name: { type: 'string', format: 'text', title: 'Name', inputMode: 'readonly' },
          email: { type: 'string', format: 'email', title: 'Email' },
        },
      }

      render(<SchemaForm schema={schemaWithReadonly} formMode="edit" />)

      const nameInput = screen.getByLabelText(/name/i)
      const emailInput = screen.getByLabelText(/email/i)

      // Name should appear disabled due to field-level readonly
      expect(nameInput).toBeDisabled()
      // Email should not be disabled
      expect(emailInput).not.toBeDisabled()
    })

    it('should make field readonly when either formMode is view or field inputMode is readonly', () => {
      const schemaWithReadonly: SchemaObject = {
        type: 'object',
        properties: {
          name: { type: 'string', format: 'text', title: 'Name', inputMode: 'readonly' },
          email: { type: 'string', format: 'email', title: 'Email' },
        },
      }

      render(<SchemaForm schema={schemaWithReadonly} formMode="view" />)

      const nameInput = screen.getByLabelText(/name/i)
      const emailInput = screen.getByLabelText(/email/i)

      // Both should appear disabled
      expect(nameInput).toBeDisabled()
      expect(emailInput).toBeDisabled()
    })

    it('should have hidden input for readonly fields to include in submission', () => {
      const initialData = { name: 'Test Name' }
      
      render(
        <SchemaForm 
          schema={{ type: 'object', properties: { name: { type: 'string', format: 'text', title: 'Name', inputMode: 'readonly' }}}}
          initialValue={initialData}
        />
      )

      // Should have a hidden input with the value for submission
      const hiddenInput = document.querySelector('input[type="hidden"][name="name"]') as HTMLInputElement
      expect(hiddenInput).toBeInTheDocument()
      expect(hiddenInput.value).toBe('Test Name')
    })

    it('should NOT validate readonly fields on submit (even if they have validation rules)', async () => {
      const user = userEvent.setup()
      const onSubmit = vi.fn()
      
      const schemaWithReadonlyAndRequired: SchemaObject = {
        type: 'object',
        properties: {
          name: { 
            type: 'string', format: 'text', 
            title: 'Name', 
            inputMode: 'readonly',
            minLength: 5, // Validation rule that would normally fail for empty value
          },
          email: { 
            type: 'string', 
            format: 'email', 
            title: 'Email',
            inputMode: 'required',
          },
        },
      }

      render(
        <SchemaForm 
          schema={schemaWithReadonlyAndRequired} 
          initialValue={{ name: '', email: '' }} // Empty values
          onSubmit={onSubmit}
        />
      )

      // Fill only the non-readonly field
      await user.clear(screen.getByLabelText(/email/i))
      await user.type(screen.getByLabelText(/email/i), 'test@example.com')

      const submitButton = screen.getByRole('button', { name: /submit/i })
      await user.click(submitButton)

      // Should submit successfully - readonly field validation should be skipped
      await waitFor(() => {
        expect(onSubmit).toHaveBeenCalledWith(
          expect.objectContaining({
            name: '', // Empty readonly field should be included without validation error
            email: 'test@example.com',
          })
        )
      })
    })

    it('should NOT show validation errors for readonly fields with empty values', async () => {
      const user = userEvent.setup()
      const onSubmit = vi.fn()
      
      const schemaWithReadonly: SchemaObject = {
        type: 'object',
        properties: {
          requiredReadonly: { 
            type: 'string', format: 'text', 
            title: 'Required Readonly', 
            inputMode: 'readonly',
            minLength: 1, // Would fail for empty string
          },
          normalField: { 
            type: 'string', format: 'text', 
            title: 'Normal Field',
            inputMode: 'required',
          },
        },
      }

      render(
        <SchemaForm 
          schema={schemaWithReadonly} 
          initialValue={{ requiredReadonly: '', normalField: '' }}
          onSubmit={onSubmit}
        />
      )

      // Leave normalField empty, fill it then submit
      await user.type(screen.getByLabelText(/normal field/i), 'test')

      const submitButton = screen.getByRole('button', { name: /submit/i })
      await user.click(submitButton)

      // Should NOT show validation error for readonly field
      await waitFor(() => {
        expect(screen.queryByText(/minLength/i)).not.toBeInTheDocument()
        expect(screen.queryByText(/must not be empty/i)).not.toBeInTheDocument()
      })

      // Should submit successfully
      expect(onSubmit).toHaveBeenCalled()
    })

    it('should exclude fields with inputMode readonly when formMode is create', () => {
      const schemaWithReadonly: SchemaObject = {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'text', title: 'ID', inputMode: 'readonly' },
          name: { type: 'string', format: 'text', title: 'Name', inputMode: 'required' },
          email: { type: 'string', format: 'email', title: 'Email' },
          status: { type: 'string', format: 'text', title: 'Status', inputMode: 'readonly' },
        },
      }

      render(<SchemaForm schema={schemaWithReadonly} formMode="create" />)

      // Readonly fields should not be rendered
      expect(screen.queryByLabelText(/^ID$/i)).not.toBeInTheDocument()
      expect(screen.queryByLabelText(/^Status$/i)).not.toBeInTheDocument()

      // Non-readonly fields should be rendered
      expect(screen.getByLabelText(/name/i)).toBeInTheDocument()
      expect(screen.getByLabelText(/email/i)).toBeInTheDocument()
    })

    it('should include readonly fields when formMode is edit', () => {
      const schemaWithReadonly: SchemaObject = {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'text', title: 'ID', inputMode: 'readonly' },
          name: { type: 'string', format: 'text', title: 'Name' },
        },
      }

      render(<SchemaForm schema={schemaWithReadonly} formMode="edit" />)

      // All fields should be rendered in edit mode
      expect(screen.getByLabelText(/^ID$/i)).toBeInTheDocument()
      expect(screen.getByLabelText(/name/i)).toBeInTheDocument()
      
      // Readonly field should be disabled
      expect(screen.getByLabelText(/^ID$/i)).toBeDisabled()
    })

    it('should hide submit and reset buttons in view mode', () => {
      render(<SchemaForm schema={basicSchema} formMode="view" />)

      // Buttons should not be rendered
      expect(screen.queryByRole('button', { name: /submit/i })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /reset/i })).not.toBeInTheDocument()
    })

    it('should show submit and reset buttons in edit mode', () => {
      render(<SchemaForm schema={basicSchema} formMode="edit" />)

      // Buttons should be rendered
      expect(screen.getByRole('button', { name: /submit/i })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /reset/i })).toBeInTheDocument()
    })

    it('should show submit and reset buttons in create mode', () => {
      render(<SchemaForm schema={basicSchema} formMode="create" />)

      // Buttons should be rendered
      expect(screen.getByRole('button', { name: /submit/i })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /reset/i })).toBeInTheDocument()
    })
  })

  describe('Schema-level Required Array', () => {
    it('should include fields from schema.required array even with empty values', async () => {
      const schemaWithRequired: SchemaObject = {
        type: 'object',
        properties: {
          name: { type: 'string', format: 'text', title: 'Name' },
          email: { type: 'string', format: 'email', title: 'Email' },
        },
        required: ['name'], // Object-level required (no inputMode on property)
      }

      const user = userEvent.setup()
      const onSubmit = vi.fn()
      render(<SchemaForm schema={schemaWithRequired} onSubmit={onSubmit} />)

      // Leave name empty but enter email
      await user.type(screen.getByLabelText(/email/i), 'test@example.com')

      const submitButton = screen.getByRole('button', { name: /submit/i })
      await user.click(submitButton)

      // Should call onSubmit with empty name (because it's in required array)
      await waitFor(() => {
        expect(onSubmit).toHaveBeenCalledWith(
          expect.objectContaining({
            name: '',
            email: 'test@example.com',
          })
        )
      })
    })

    it('should validate object-level required fields exist even if empty', async () => {
      const schemaWithRequired: SchemaObject = {
        type: 'object',
        properties: {
          name: { type: 'string', format: 'text', title: 'Name' },
          email: { type: 'string', format: 'email', title: 'Email' },
        },
        required: ['name'], // name must exist in data
      }

      const user = userEvent.setup()
      const onSubmit = vi.fn()
      
      // Initialize with data that has name (empty string is valid)
      render(
        <SchemaForm 
          schema={schemaWithRequired} 
          initialValue={{ name: '', email: '' }}
          onSubmit={onSubmit} 
        />
      )

      // Enter only email
      await user.clear(screen.getByLabelText(/email/i))
      await user.type(screen.getByLabelText(/email/i), 'test@example.com')

      const submitButton = screen.getByRole('button', { name: /submit/i })
      await user.click(submitButton)

      // Form should submit successfully because name exists (even though empty)
      await waitFor(() => {
        expect(onSubmit).toHaveBeenCalled()
      })
    })

    it('should differentiate between inputMode required and schema required', async () => {
      const schema: SchemaObject = {
        type: 'object',
        properties: {
          name: { type: 'string', format: 'text', title: 'Name', inputMode: 'required' }, // UI required (non-empty)
          email: { type: 'string', format: 'email', title: 'Email' }, // No UI marker
        },
        required: ['email'], // email must exist in data (but can be empty)
      }

      const user = userEvent.setup()
      const onSubmit = vi.fn()
      render(<SchemaForm schema={schema} onSubmit={onSubmit} />)

      // Enter name but leave email empty
      await user.type(screen.getByLabelText(/name/i), 'John Doe')

      const submitButton = screen.getByRole('button', { name: /submit/i })
      await user.click(submitButton)

      // Should include empty email (schema required) but not fail on it being empty
      await waitFor(() => {
        expect(onSubmit).toHaveBeenCalledWith(
          expect.objectContaining({
            name: 'John Doe',
            email: '',
          })
        )
      })
    })

    it('should include optional fields with empty values in submission', async () => {
      // Optional fields (not in required array, no inputMode required) should still be included
      const schema: SchemaObject = {
        type: 'object',
        properties: {
          name: { type: 'string', format: 'text', title: 'Name', inputMode: 'required' },
          email: { type: 'string', format: 'email', title: 'Email' }, // Optional
          age: { type: 'integer', format: 'int32', title: 'Age' }, // Optional
        },
      }

      const user = userEvent.setup()
      const onSubmit = vi.fn()
      render(<SchemaForm schema={schema} onSubmit={onSubmit} />)

      // Fill only required field, leave optional fields empty
      await user.type(screen.getByLabelText(/name/i), 'John Doe')

      const submitButton = screen.getByRole('button', { name: /submit/i })
      await user.click(submitButton)

      // Should include ALL schema properties, even empty optional ones
      await waitFor(() => {
        expect(onSubmit).toHaveBeenCalledWith(
          expect.objectContaining({
            name: 'John Doe',
            email: '',
            age: undefined, // or '' depending on field type
          })
        )
      })
    })

    it('should display schema validation errors in UI', async () => {
      // Create an invalid schema that will fail schema validation
      const invalidSchema: SchemaObject = {
        type: 'object',
        properties: {
          name: { type: 'string', format: 'text', title: 'Name' },
        },
        required: 'invalid_format' as any, // Should be array, not string
      }

      const user = userEvent.setup()
      const onSubmit = vi.fn()
      render(<SchemaForm schema={invalidSchema} onSubmit={onSubmit} />)

      await user.type(screen.getByLabelText(/name/i), 'John Doe')

      const submitButton = screen.getByRole('button', { name: /submit/i })
      await user.click(submitButton)

      // Should display schema validation error in UI
      await waitFor(() => {
        expect(screen.getByText(/invalid schema/i)).toBeInTheDocument()
      })

      // Should not call onSubmit
      expect(onSubmit).not.toHaveBeenCalled()
    })

    it('should display validation errors for non-existent required fields in UI', async () => {
      // Schema with required field that doesn't exist in properties
      const schema: SchemaObject = {
        type: 'object',
        properties: {
          name: { type: 'string', format: 'text', title: 'Name', inputMode: 'required' },
        },
        required: ['name', 'nonExistent'], // 'nonExistent' is not in properties
      }

      const user = userEvent.setup()
      const onSubmit = vi.fn()
      render(<SchemaForm schema={schema} onSubmit={onSubmit} />)

      // Fill in name
      await user.type(screen.getByLabelText(/name/i), 'John Doe')

      const submitButton = screen.getByRole('button', { name: /submit/i })
      await user.click(submitButton)

      // Should display validation error for the missing required field
      await waitFor(() => {
        expect(screen.getByText(/validation error/i)).toBeInTheDocument()
        expect(screen.getByText(/nonExistent/i)).toBeInTheDocument()
        expect(screen.getByText(/must have required property/i)).toBeInTheDocument()
      })

      // Should not call onSubmit
      expect(onSubmit).not.toHaveBeenCalled()
    })
  })

  describe('Readonly vs Disabled Field Submission', () => {
    it('should submit readonly fields but NOT submit disabled fields', async () => {
      const user = userEvent.setup()
      const onSubmit = vi.fn()
      
      const schema: SchemaObject = {
        type: 'object',
        properties: {
          name: {
            type: 'string', format: 'text',
            title: 'Name',
            inputMode: 'required',
          },
          id: {
            type: 'integer', format: 'int32',
            title: 'ID',
            inputMode: 'readonly',
            default: 123,
          },
          created_at: {
            type: 'string', format: 'text',
            title: 'Created At',
            inputMode: 'disabled',
            default: '2025-01-01',
          },
          updated_at: {
            type: 'string', format: 'text',
            title: 'Updated At',
            inputMode: 'disabled',
            default: '2025-01-02',
          },
        },
      }

      const initialValue = {
        name: '',
        id: 123,
        created_at: '2025-01-01',
        updated_at: '2025-01-02',
      }

      render(<SchemaForm schema={schema} initialValue={initialValue} onSubmit={onSubmit} formMode="edit" />)

      const nameInput = screen.getByLabelText(/name/i)
      const submitButton = screen.getByRole('button', { name: /submit/i })

      await user.type(nameInput, 'John Doe')
      await user.click(submitButton)

      await waitFor(() => {
        expect(onSubmit).toHaveBeenCalled()
      })

      const submittedData = onSubmit.mock.calls[0][0]
      
      // Readonly fields SHOULD be submitted
      expect(submittedData).toHaveProperty('id', 123)

      // Disabled fields should NOT be submitted
      expect(submittedData).not.toHaveProperty('created_at')
      expect(submittedData).not.toHaveProperty('updated_at')
    })

    // Regression: get_schema emits synthetic label companions (ctype '_label' and
    // 'fk_label') as readonly properties. They are computed projections, not real
    // columns, so including them in a PATCH/POST body makes PostgREST reject the
    // whole write with PGRST204 "Could not find the '<col>' column". They must be
    // excluded from the submit payload even though they are 'readonly' (and would
    // otherwise be submitted in edit mode).
    it('should NOT submit synthetic label companion fields (_label / fk_label)', async () => {
      const user = userEvent.setup()
      const onSubmit = vi.fn()

      const schema: SchemaObject = {
        type: 'object',
        properties: {
          name: { type: 'string', format: 'text', title: 'Name', inputMode: 'required' },
          module_id: { type: 'integer', format: 'int32', title: 'Module', inputMode: 'default' },
          // FK label companion — composed label of the referenced row
          module_id_label: {
            type: 'string', format: 'text',
            title: 'Module',
            ctype: 'fk_label',
            inputMode: 'readonly',
            writable: false,
          },
          // Row-level composed label
          _label: {
            type: 'string', format: 'text',
            title: 'Entity',
            ctype: '_label',
            inputMode: 'readonly',
            writable: false,
          },
        },
      }

      render(
        <SchemaForm
          schema={schema}
          initialValue={{ name: '', module_id: 1 }}
          onSubmit={onSubmit}
          formMode="edit"
        />
      )

      await user.type(screen.getByLabelText(/name/i), 'Interview Scorecards')
      await user.click(screen.getByRole('button', { name: /submit/i }))

      await waitFor(() => {
        expect(onSubmit).toHaveBeenCalled()
      })

      const submittedData = onSubmit.mock.calls[0][0]

      // Real columns are submitted...
      expect(submittedData).toHaveProperty('name', 'Interview Scorecards')
      expect(submittedData).toHaveProperty('module_id', 1)
      // ...but synthetic label companions must never reach the write payload.
      expect(submittedData).not.toHaveProperty('_label')
      expect(submittedData).not.toHaveProperty('module_id_label')

      // They must also not be rendered as phantom form fields. Only the real
      // 'Module' (module_id) field should exist, not a duplicate from the label.
      expect(screen.getAllByLabelText(/^module$/i)).toHaveLength(1)
      expect(screen.queryByLabelText(/^entity$/i)).not.toBeInTheDocument()
    })

    // users.is_active_user: a predefined filter has no column, so the form
    // neither draws it nor sends it, even when the record carries a value.
    it('should neither render nor submit ctype filter fields', async () => {
      const user = userEvent.setup()
      const onSubmit = vi.fn()

      const schema: SchemaObject = {
        type: 'object',
        properties: {
          display_name: { type: 'string', format: 'text', title: 'Display Name', inputMode: 'required' },
          is_active_user: {
            type: 'boolean',
            format: 'filter',
            title: 'Active users',
            ctype: 'filter',
            inputMode: 'disabled',
            writable: false,
            filter: { filter: { '==': [{ var: 'is_agent' }, false] } },
          },
        },
      }

      render(
        <SchemaForm
          schema={schema}
          initialValue={{ display_name: '', is_active_user: true }}
          onSubmit={onSubmit}
          formMode="edit"
        />
      )

      expect(screen.queryByLabelText(/active users/i)).not.toBeInTheDocument()

      await user.type(screen.getByLabelText(/display name/i), 'Ada')
      await user.click(screen.getByRole('button', { name: /submit/i }))

      await waitFor(() => {
        expect(onSubmit).toHaveBeenCalled()
      })
      const submittedData = onSubmit.mock.calls[0][0]
      expect(submittedData).toHaveProperty('display_name', 'Ada')
      expect(submittedData).not.toHaveProperty('is_active_user')
    })
  })
})

describe('derived ctypes default to disabled', () => {
  // Northwind orders.subtotal is ctype rollup with inputMode default; amount on
  // order_details is ctype computed with the same leftover default; orders.label
  // is ctype computed_label with required. Writing them back either overwrites
  // the derivation or is rejected, so default and required must match an
  // explicit disabled field: shown, not editable, excluded from submit.
  const derivedCtypes = ['rollup', 'computed', 'computed_label'] as const

  function orderSchema(overrides: Record<string, unknown> = {}) {
    return {
      type: 'object',
      properties: {
        customer_id: { type: 'string', format: 'text', title: 'Customer', inputMode: 'required' },
        subtotal: {
          type: 'number',
          format: 'double',
          title: 'Subtotal',
          ctype: 'rollup',
          inputMode: 'default',
          ...overrides,
        },
      },
    } as SchemaObject
  }

  it.each(derivedCtypes)('makes a ctype %s field with inputMode default not editable', (ctype) => {
    render(
      <SchemaForm
        schema={{
          type: 'object',
          properties: {
            total: { type: 'number', format: 'double', title: 'Total', ctype, inputMode: 'default' },
          },
        }}
        formMode="edit"
        initialValue={{ total: 42 }}
      />,
    )
    const field = screen.getByLabelText(/^Total/)
    expect(field).toBeDisabled()
    expect(field).toHaveValue('42')
  })

  it('treats a missing inputMode the same as default', () => {
    render(
      <SchemaForm
        schema={{
          type: 'object',
          properties: {
            subtotal: { type: 'number', format: 'double', title: 'Subtotal', ctype: 'rollup' },
          },
        }}
        formMode="edit"
        initialValue={{ subtotal: 10 }}
      />,
    )
    expect(screen.getByLabelText(/^Subtotal/)).toBeDisabled()
  })

  it('excludes a default rollup from submit, like an explicit disabled field', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(
      <SchemaForm
        schema={orderSchema()}
        formMode="edit"
        initialValue={{ customer_id: 'ALFKI', subtotal: 137.5 }}
        onSubmit={onSubmit}
      />,
    )

    await user.click(screen.getByRole('button', { name: /submit/i }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())

    const submitted = onSubmit.mock.calls[0][0]
    expect(submitted).toHaveProperty('customer_id', 'ALFKI')
    expect(submitted).not.toHaveProperty('subtotal')
  })

  it('does not draw a default rollup in create mode, like other disabled fields', () => {
    render(<SchemaForm schema={orderSchema()} formMode="create" />)
    expect(screen.queryByLabelText(/^Subtotal/)).not.toBeInTheDocument()
    expect(screen.getByLabelText(/^Customer/)).toBeInTheDocument()
  })

  it('keeps an ordinary default field editable', () => {
    render(
      <SchemaForm
        schema={{
          type: 'object',
          properties: {
            freight: { type: 'number', format: 'double', title: 'Freight', inputMode: 'default' },
          },
        }}
        formMode="edit"
        initialValue={{ freight: 5 }}
      />,
    )
    expect(screen.getByLabelText(/^Freight/)).not.toBeDisabled()
  })

  // The server owns a derived value, so the ctype, not the mode, keeps it out of
  // every save. An ordinary readonly field is still submitted; a derived one is not.
  it('draws an explicit readonly rollup as declared, and leaves it out of the save', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(
      <SchemaForm
        schema={orderSchema({ inputMode: 'readonly' })}
        formMode="edit"
        initialValue={{ customer_id: 'ALFKI', subtotal: 137.5 }}
        onSubmit={onSubmit}
      />,
    )

    expect(screen.getByLabelText(/^Subtotal/)).toBeDisabled()
    await user.click(screen.getByRole('button', { name: /submit/i }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit.mock.calls[0][0]).toEqual({ customer_id: 'ALFKI' })
  })

  it.each(derivedCtypes)('leaves a hidden %s field out of the save, and still sends an ordinary hidden one', async (ctype) => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(
      <SchemaForm
        schema={{
          type: 'object',
          properties: {
            customer_id: { type: 'string', format: 'text', title: 'Customer', inputMode: 'required' },
            region: { type: 'string', format: 'text', title: 'Region', inputMode: 'hidden' },
            total: { type: 'number', format: 'double', title: 'Total', ctype, inputMode: 'hidden' },
          },
        }}
        formMode="edit"
        initialValue={{ customer_id: 'ALFKI', region: 'WA', total: 42 }}
        onSubmit={onSubmit}
      />,
    )

    await user.click(screen.getByRole('button', { name: /submit/i }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit.mock.calls[0][0]).toEqual({ customer_id: 'ALFKI', region: 'WA' })
  })

  it('does not let an empty derived field in the required list block the save', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(
      <SchemaForm
        schema={{
          type: 'object',
          properties: {
            customer_id: { type: 'string', format: 'text', title: 'Customer', inputMode: 'required' },
            label: { type: 'string', format: 'text', title: 'Order Id', ctype: 'computed_label', inputMode: 'readonly' },
          },
          required: ['customer_id', 'label'],
        }}
        formMode="edit"
        initialValue={{ customer_id: 'ALFKI', label: '' }}
        onSubmit={onSubmit}
      />,
    )

    await user.click(screen.getByRole('button', { name: /submit/i }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit.mock.calls[0][0]).toEqual({ customer_id: 'ALFKI' })
  })

  // Northwind orders.label is the entity's label column, ctype computed_label, and
  // get_schema ships it `required` because the column is NOT NULL.
  function labelSchema() {
    return {
      type: 'object',
      properties: {
        customer_id: { type: 'string', format: 'text', title: 'Customer', inputMode: 'required' },
        label: { type: 'string', format: 'text', title: 'Order Id', ctype: 'computed_label', inputMode: 'required' },
      },
      required: ['customer_id', 'label'],
    } as SchemaObject
  }

  it.each(derivedCtypes)('makes a ctype %s field with inputMode required not editable', (ctype) => {
    render(
      <SchemaForm
        schema={{
          type: 'object',
          properties: {
            total: { type: 'number', format: 'double', title: 'Total', ctype, inputMode: 'required' },
          },
        }}
        formMode="edit"
        initialValue={{ total: 42 }}
      />,
    )
    const field = screen.getByLabelText(/^Total/)
    expect(field).toBeDisabled()
    expect(field).toHaveValue('42')
  })

  it('excludes a required computed_label from an edit submit', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(
      <SchemaForm
        schema={labelSchema()}
        formMode="edit"
        initialValue={{ customer_id: 'ALFKI', label: '10248' }}
        onSubmit={onSubmit}
      />,
    )

    expect(screen.getByLabelText(/^Order Id/)).toBeDisabled()
    await user.click(screen.getByRole('button', { name: /submit/i }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit.mock.calls[0][0]).toHaveProperty('customer_id', 'ALFKI')
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty('label')
  })

  it('creates a record without asking for a required computed_label', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(<SchemaForm schema={labelSchema()} formMode="create" onSubmit={onSubmit} />)

    // Not drawn on a create form: `Order {id}` has no id before the save.
    expect(screen.queryByLabelText(/^Order Id/)).not.toBeInTheDocument()
    await user.type(screen.getByLabelText(/^Customer/), 'ALFKI')
    await user.click(screen.getByRole('button', { name: /submit/i }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit.mock.calls[0][0]).toEqual({ customer_id: 'ALFKI' })
  })

  it('maps an input_type_rule that returns required onto disabled for a computed field', () => {
    render(
      <SchemaForm
        schema={{
          type: 'object',
          properties: {
            amount: {
              type: 'number',
              format: 'double',
              title: 'Amount',
              ctype: 'computed',
              inputMode: 'default',
              input_type_rule: { if: [true, 'required', 'default'] },
            },
          },
        }}
        formMode="edit"
        initialValue={{ amount: 20 }}
      />,
    )
    expect(screen.getByLabelText(/^Amount/)).toBeDisabled()
  })

  it.each(['rollup', 'computed'] as const)(
    'draws a hidden %s field disabled when a rule switches it to default while the form is open, and does not send it',
    async (ctype) => {
      const user = userEvent.setup()
      const onSubmit = vi.fn()
      render(
        <SchemaForm
          schema={{
            type: 'object',
            properties: {
              kind: { type: 'string', format: 'text', title: 'Kind' },
              amount: {
                type: 'number',
                format: 'double',
                title: 'Amount',
                ctype,
                inputMode: 'hidden',
                input_type_rule: { if: [{ '==': [{ var: 'kind' }, 'show'] }, 'default', 'hidden'] },
              },
              // The same rule on an ordinary field: it must come out editable, so
              // the rule really answered `default` and only the ctype disables Amount.
              note: {
                type: 'string',
                format: 'text',
                title: 'Note',
                inputMode: 'hidden',
                input_type_rule: { if: [{ '==': [{ var: 'kind' }, 'show'] }, 'default', 'hidden'] },
              },
            },
          }}
          formMode="edit"
          initialValue={{ kind: '', amount: 20, note: '' }}
          onSubmit={onSubmit}
        />,
      )

      expect(screen.queryByLabelText(/^Amount/)).not.toBeInTheDocument()
      expect(screen.queryByLabelText(/^Note/)).not.toBeInTheDocument()
      await user.type(screen.getByLabelText(/^Kind/), 'show')

      const amount = await screen.findByLabelText(/^Amount/)
      expect(amount).toBeDisabled()
      expect(amount).toHaveValue('20')
      expect(screen.getByLabelText(/^Note/)).toBeEnabled()

      await user.click(screen.getByRole('button', { name: /submit/i }))
      await waitFor(() => expect(onSubmit).toHaveBeenCalled())
      expect(onSubmit.mock.calls[0][0]).toEqual({ kind: 'show', note: '' })
    },
  )

  it('maps an input_type_rule that returns default onto disabled for a computed field', () => {
    render(
      <SchemaForm
        schema={{
          type: 'object',
          properties: {
            amount: {
              type: 'number',
              format: 'double',
              title: 'Amount',
              ctype: 'computed',
              inputMode: 'default',
              input_type_rule: { if: [true, 'default', 'required'] },
            },
          },
        }}
        formMode="edit"
        initialValue={{ amount: 20 }}
      />,
    )
    expect(screen.getByLabelText(/^Amount/)).toBeDisabled()
  })
})

describe('rollup drill-down', () => {
  // applications.interview_count: ctype rollup, link_field interviews.application_id.
  // The icon next to the disabled count opens that table filtered to this row.
  const applicationSchema = {
    type: 'object',
    properties: {
      id: { type: 'integer', format: 'int32', title: 'Id', ctype: 'id' },
      freight: { type: 'number', format: 'double', title: 'Freight', inputMode: 'default' },
      interview_count: {
        type: 'integer',
        format: 'int32',
        title: 'Interview count',
        ctype: 'rollup',
        inputMode: 'default',
        rollup: {
          function: 'count',
          link_field: 'interviews.application_id',
          include_hidden_rows: true,
        },
      },
    },
    table: {
      table_name: 'applications',
      module_slug: 'applicant-tracking',
      id_column: 'id',
      label_column: 'id',
    },
    children: [
      {
        id: 'interviews.application_id',
        title: 'Application',
        singular_label: 'Interview',
        plural_label: 'Interviews',
        id_column: 'id',
        label_column: 'id',
      },
    ],
  } as SchemaObject

  it('shows a link on the rollup to the linked table filtered by this row', () => {
    render(
      <SchemaForm
        schema={applicationSchema}
        formMode="edit"
        initialValue={{ id: 9, interview_count: 2, freight: 1 }}
      />,
    )
    const link = screen.getByRole('link', { name: 'Open Interviews' })
    expect(link).toHaveAttribute('target', '_blank')
    const url = new URL(link.getAttribute('href')!, 'https://example.test')
    expect(url.pathname).toBe('/applicant-tracking/interviews')
    expect(url.searchParams.get('page')).toBe('1')
    expect(url.searchParams.get('sortBy')).toBe('id')
    expect(url.searchParams.get('sortOrder')).toBe('desc')
    expect(JSON.parse(url.searchParams.get('filters')!)).toEqual([
      {
        id: 'application_id',
        value: '9',
        variant: 'select',
        operator: 'eq',
        joinOperator: 'and',
      },
    ])
  })

  it('does not put a drill-down on a non-rollup number beside it', () => {
    render(
      <SchemaForm
        schema={applicationSchema}
        formMode="edit"
        initialValue={{ id: 9, interview_count: 2, freight: 1 }}
      />,
    )
    expect(screen.getByRole('link', { name: 'Open Interviews' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Open Freight' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('link')).toHaveLength(1)
  })

  it('still offers the link in view mode', () => {
    render(
      <SchemaForm
        schema={applicationSchema}
        formMode="view"
        initialValue={{ id: 9, interview_count: 2 }}
      />,
    )
    expect(screen.getByRole('link', { name: 'Open Interviews' })).toBeInTheDocument()
  })
})

describe('rollup drill-down against the tenant schema', () => {
  beforeEach(async () => {
    await bootApp()
  })

  // Northwind suppliers.product_count counts products over products.supplier_id.
  // That is a `reference` link, and get_schema lists only `parent` links as
  // children, so the form has no plural for it and loads the products schema:
  // the path no form-harness test above can take.
  it('names the link from the linked table plural when children is empty', async () => {
    const metadata = await callRpc<EntityMetadata>('get_schema', { p_table_name: 'suppliers' }, testToken())
    expect(metadata.children ?? []).toEqual([])
    expect(metadata.properties?.product_count?.rollup?.link_field).toBe('products.supplier_id')
    const idColumn = String(metadata.table?.id_column)

    render(
      <AppHarness>
        <TooltipProvider>
          <SchemaForm
            schema={metadata as SchemaObject}
            formMode="edit"
            initialValue={{ [idColumn]: 9, product_count: 2 }}
          />
        </TooltipProvider>
      </AppHarness>,
    )

    expect(await screen.findByRole('link', { name: 'Open Products' })).toBeInTheDocument()
  })
})

/**
 * A field with no format stops the form dead. An unknown format name does not:
 * it is logged and the field renders as text, so a catalog that lags the
 * platform still produces an editable form.
 */
describe('strict format resolution', () => {
  /**
   * A real error boundary, so the throw is observed the way the router's
   * `defaultErrorComponent` observes it. React logs a caught error to
   * console.error; the spy silences that one line and is restored, never
   * reassigned.
   */
  class Boundary extends Component<{ children: ReactNode }, { message?: string }> {
    state: { message?: string } = {}
    static getDerivedStateFromError(error: Error) {
      return { message: error.message }
    }
    render() {
      if (this.state.message) return <p data-testid="boundary">{this.state.message}</p>
      return this.props.children
    }
  }

  function renderCaught(schema: SchemaObject, onSubmit = vi.fn()) {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      render(
        <Boundary>
          <SchemaForm schema={schema} onSubmit={onSubmit} />
        </Boundary>,
      )
    } finally {
      spy.mockRestore()
    }
    return onSubmit
  }

  const withProperty = (property: Record<string, unknown>): SchemaObject => ({
    type: 'object',
    properties: { ship_via: { title: 'Shipper', ...property } },
  })

  it('throws for a field with no format', () => {
    renderCaught(withProperty({ type: 'integer' }))
    expect(screen.getByTestId('boundary')).toHaveTextContent('{label} ({field}) has no format.')
  })

  it('throws for an empty format', () => {
    renderCaught(withProperty({ type: 'string', format: '' }))
    expect(screen.getByTestId('boundary')).toHaveTextContent('{label} ({field}) has no format.')
  })

  it('renders an unknown format as a text input and logs the name', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      render(
        <SchemaForm
          schema={withProperty({ type: 'string', format: 'no-such-format' })}
          onSubmit={vi.fn()}
        />,
      )
      const input = screen.getByRole('textbox', { name: 'Shipper' })
      expect(input).toBeInTheDocument()
      expect(input).toHaveAttribute('type', 'text')
      expect(spy).toHaveBeenCalledWith(
        'Shipper (ship_via) has the format "no-such-format", which is not supported.',
      )
    } finally {
      spy.mockRestore()
    }
  })

  it('renders every unknown format as text, logging each name', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      render(
        <SchemaForm
          schema={{
            type: 'object',
            properties: {
              name: { type: 'string', format: 'text', title: 'Name' },
              alpha: { type: 'string', format: 'newtype-a', title: 'Alpha' },
              beta: { type: 'string', format: 'newtype-b', title: 'Beta' },
            },
          }}
        />,
      )
      expect(screen.getByRole('textbox', { name: 'Name' })).toHaveAttribute('type', 'text')
      expect(screen.getByRole('textbox', { name: 'Alpha' })).toHaveAttribute('type', 'text')
      expect(screen.getByRole('textbox', { name: 'Beta' })).toHaveAttribute('type', 'text')
      expect(spy).toHaveBeenCalledWith(
        'Alpha (alpha) has the format "newtype-a", which is not supported.',
      )
      expect(spy).toHaveBeenCalledWith(
        'Beta (beta) has the format "newtype-b", which is not supported.',
      )
    } finally {
      spy.mockRestore()
    }
  })

  it('renders no field and never submits when a format is missing', async () => {
    const onSubmit = renderCaught(withProperty({ type: 'integer' }))
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /save|submit/i })).not.toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('throws in view mode too', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      render(
        <Boundary>
          <SchemaForm schema={withProperty({ type: 'integer' })} formMode="view" />
        </Boundary>,
      )
    } finally {
      spy.mockRestore()
    }
    expect(screen.getByTestId('boundary')).toHaveTextContent('has no format')
  })

  it('does not throw for the synthetic label companions', () => {
    render(
      <SchemaForm
        schema={{
          type: 'object',
          properties: {
            name: { type: 'string', format: 'text', title: 'Name' },
            _label: { type: 'string', ctype: '_label' },
            owner_id_label: { type: 'string', ctype: 'fk_label' },
          },
        }}
      />,
    )
    expect(screen.getByLabelText(/name/i)).toBeInTheDocument()
  })
})

describe('structured data saves parsed values', () => {
  // The union type get_schema really sends for the JSON family — verified
  // against the tenant, where `fields.input_type_rule` (jsonlogic) and
  // `fields.enum_values` (json) both carry it. It is what lets the editor's
  // STRING reach the validator: sem-schema parses the text for these two
  // formats, so a narrower `type: 'object'` would reject the editor's own
  // output before the format keyword ever ran.
  const JSON_UNION = ['object', 'array', 'string', 'number', 'integer', 'boolean', 'null']
  const schema: SchemaObject = {
    type: 'object',
    properties: {
      rule: { type: JSON_UNION, format: 'jsonlogic', title: 'Rule' },
      // `array` is declared `type: 'array'` by the catalog, NOT the union — so
      // this one exercises validateField's parse-before-validate branch: the
      // editor hands back a string, and without the parse it fails "must be
      // array" before the schema is ever consulted.
      tags: { type: 'array', format: 'array', title: 'Tags', default: [] },
    },
  }

  it('sends an object, not the editor text', async () => {
    const onSubmit = vi.fn()
    const user = userEvent.setup()
    render(
      <SchemaForm
        schema={schema}
        onSubmit={onSubmit}
        initialValue={{ rule: '{"==":[1,1]}', tags: '["a"]' }}
      />,
    )

    await user.click(screen.getByRole('button', { name: /save|submit/i }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ rule: { '==': [1, 1] }, tags: ['a'] })
  })

  it('saves the property default when the editor is emptied', async () => {
    const onSubmit = vi.fn()
    const user = userEvent.setup()
    render(<SchemaForm schema={schema} onSubmit={onSubmit} initialValue={{ rule: '', tags: '' }} />)

    await user.click(screen.getByRole('button', { name: /save|submit/i }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    // `tags` declares `default: []`; `rule` declares none, so it is null.
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ rule: null, tags: [] })
  })
})

describe('jsonlogic errors reach the editor', () => {
  const JSON_UNION = ['object', 'array', 'string', 'number', 'integer', 'boolean', 'null']
  const schema: SchemaObject = {
    type: 'object',
    properties: { rule: { type: JSON_UNION, format: 'jsonlogic', title: 'Rule' } },
  }

  it('shows the package’s own message and refuses to save', async () => {
    const onSubmit = vi.fn()
    const user = userEvent.setup()
    render(<SchemaForm schema={schema} onSubmit={onSubmit} initialValue={{ rule: '{"vra":[1]}' }} />)

    await user.click(screen.getByRole('button', { name: /save|submit/i }))

    // sem-schema names the operator and suggests the fix. That message cannot be
    // a catalog key — it carries the operator and a path — so it is shown as the
    // package writes it, which is why validationMessages captures it before
    // ajv-i18n overwrites every `format` error with a generic sentence.
    await waitFor(() => expect(screen.getByText(/unknown operator "vra"/)).toBeInTheDocument())
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('saves a valid rule as an object', async () => {
    const onSubmit = vi.fn()
    const user = userEvent.setup()
    render(<SchemaForm schema={schema} onSubmit={onSubmit} initialValue={{ rule: '{"var":"x"}' }} />)

    await user.click(screen.getByRole('button', { name: /save|submit/i }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ rule: { var: 'x' } })
  })

  it.each(['', '{}'])('accepts %p', async (value) => {
    const onSubmit = vi.fn()
    const user = userEvent.setup()
    render(<SchemaForm schema={schema} onSubmit={onSubmit} initialValue={{ rule: value }} />)

    await user.click(screen.getByRole('button', { name: /save|submit/i }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
  })
})

describe('empty optional fields, and errors on fields the form does not draw', () => {
  // The key get_schema sends for a has_a entity (`vendors` on the test tenant),
  // as sent: optional, no default, a TypeID pattern, and a rule that makes it
  // readonly once it holds a value. The database gives a new record its base
  // record's key when `id` is absent, and rejects `''` as a malformed TypeID.
  const TYPEID = '^([a-z]([a-z_]{0,61}[a-z])?_)?[0-7][0123456789abcdefghjkmnpqrstvwxyz]{25}$'
  const hasA: SchemaObject = {
    type: 'object',
    properties: {
      id: {
        type: 'string', format: 'string', title: 'Id', pattern: TYPEID, inputMode: 'default',
        input_type_rule: { if: [{ var: 'id' }, 'readonly', 'default'] },
      },
      name: { type: 'string', format: 'text', title: 'Name', default: '', inputMode: 'required' },
    },
    required: [],
  }

  it('leaves an empty key out of a create, so the database assigns it', async () => {
    const onSubmit = vi.fn()
    const user = userEvent.setup()
    render(<SchemaForm schema={hasA} formMode="create" onSubmit={onSubmit} />)

    await user.type(screen.getByLabelText(/^Name/), 'Acme')
    await user.click(screen.getByRole('button', { name: 'Submit' }))

    // Not a pattern error for a field nobody filled in, and no `id: ''`.
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit.mock.calls[0][0]).toEqual({ name: 'Acme' })
  })

  it('keeps an empty optional value in an edit, without checking it against its pattern', async () => {
    // Leaving it out of a PATCH would make clearing a text field impossible.
    const schema: SchemaObject = {
      type: 'object',
      properties: { code: { type: 'string', format: 'text', title: 'Code', pattern: '^[A-Z]{3}$' } },
    }
    const onSubmit = vi.fn()
    const user = userEvent.setup()
    render(<SchemaForm schema={schema} formMode="edit" initialValue={{ code: '' }} onSubmit={onSubmit} />)

    await user.click(screen.getByRole('button', { name: 'Submit' }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit.mock.calls[0][0]).toEqual({ code: '' })
  })

  it('shows the error of a field a rule took off the screen, and Submit still works after it', async () => {
    const onSubmit = vi.fn()
    const user = userEvent.setup()
    render(<SchemaForm schema={hasA} formMode="create" onSubmit={onSubmit} />)

    // The key's rule reads the value being typed, so one character makes the
    // field readonly — and a create form does not draw a readonly field.
    await user.type(screen.getByLabelText(/^Id/), 'x')
    expect(screen.queryByLabelText(/^Id/)).not.toBeInTheDocument()
    await user.type(screen.getByLabelText(/^Name/), 'Acme')
    await user.click(screen.getByRole('button', { name: 'Submit' }))

    // The value is still in the form and still fails; the error says so where
    // it can be seen, instead of on a field that is not there.
    expect(await screen.findByText(/^Id: must match pattern/)).toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()

    // Reset brings the key back empty, and the banner's own error must not
    // block the next attempt.
    await user.click(screen.getByRole('button', { name: 'Reset' }))
    await user.type(screen.getByLabelText(/^Name/), 'Acme')
    await user.click(screen.getByRole('button', { name: 'Submit' }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit.mock.calls[0][0]).toEqual({ name: 'Acme' })
    expect(screen.queryByText(/^Id: /)).not.toBeInTheDocument()
  })

  it('does not let an error on a field that has since left the screen block the next submit', async () => {
    // TanStack Form re-runs the validators of mounted fields only, and stops a
    // submit while any field holds an error. `code` fails while it is on screen,
    // is then emptied (valid: it is optional) and taken off the screen by the
    // rule — its old error has nothing left that could clear it.
    const schema: SchemaObject = {
      type: 'object',
      properties: {
        kind: { type: 'string', format: 'text', title: 'Kind' },
        code: {
          type: 'string', format: 'text', title: 'Code', pattern: '^[A-Z]{3}$',
          input_type_rule: { if: [{ '==': [{ var: 'kind' }, 'none'] }, 'readonly', 'default'] },
        },
      },
    }
    const onSubmit = vi.fn()
    const user = userEvent.setup()
    render(<SchemaForm schema={schema} formMode="create" initialValue={{ code: 'ab' }} onSubmit={onSubmit} />)

    await user.click(screen.getByRole('button', { name: 'Submit' }))
    const code = screen.getByLabelText(/^Code/)
    await waitFor(() => expect(code).toHaveAttribute('aria-invalid', 'true'))
    // SchemaForm moves focus to the first error on a timer; typing before it
    // fires would land in the wrong field.
    await waitFor(() => expect(code).toHaveFocus())

    await user.clear(code)
    await user.type(screen.getByLabelText(/^Kind/), 'none')
    expect(screen.queryByLabelText(/^Code/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Submit' }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit.mock.calls[0][0]).toEqual({ kind: 'none' })
  })
})

describe('input_type_rule can use the Semantius operators', () => {
  const renderRule = (rule: unknown, initialValue: Record<string, unknown> = {}) => {
    const schema: SchemaObject = {
      type: 'object',
      properties: {
        kind: { type: 'string', format: 'text', title: 'Kind' },
        code: { type: 'string', format: 'text', title: 'Code', input_type_rule: rule },
      },
    }
    render(<SchemaForm schema={schema} formMode="create" initialValue={initialValue} onSubmit={vi.fn()} />)
  }
  const expectHidden = () => expect(screen.queryByLabelText(/^Code/)).not.toBeInTheDocument()
  const expectShown = () => expect(screen.getByLabelText(/^Code/)).toBeInTheDocument()

  afterEach(() => {
    setRuleUser(null)
  })

  it('runs a date operator', () => {
    renderRule({ if: [{ '==': [{ date_part: ['2026-12-31', 'weekday'] }, 4] }, 'hidden', 'default'] })
    expectHidden()
  })

  it('sees $today', () => {
    renderRule({ if: [{ var: '$today' }, 'hidden', 'default'] })
    expectHidden()
  })

  it('runs has_permission for a user who holds the permission', () => {
    setRuleUser({ permissions: ['orders:approve'] })
    renderRule({ if: [{ has_permission: 'orders:approve' }, 'hidden', 'default'] })
    expectHidden()
  })

  it('runs has_permission for a user who does not', () => {
    setRuleUser({ permissions: [] })
    renderRule({ if: [{ has_permission: 'orders:approve' }, 'hidden', 'default'] })
    expectShown()
  })

  it('runs is_match', () => {
    renderRule({ if: [{ is_match: [{ var: 'kind' }, '^no'] }, 'hidden', 'default'] }, { kind: 'none' })
    expectHidden()
  })

  it('binds let before evaluating the body', () => {
    renderRule({ let: ['k', { var: 'kind' }, { if: [{ '==': [{ var: 'k' }, 'none'] }, 'hidden', 'default'] }] }, { kind: 'none' })
    expectHidden()
  })

  it('keeps the static mode for a set_record while its row has not arrived', () => {
    // Rendered without the app, so the fetch for the row fails and the rule waits.
    renderRule({ set_record: ['r', 'orders', { var: 'kind' }, 'hidden'] }, { kind: '1' })
    expectShown()
  })

  // Each rule below answers what evaluate_json_logic answers for it (postgres18-ext).
  // The browser's earlier evaluator gave the opposite mode for every one.
  describe('operators that answer as the server does', () => {
    it('reads substr of a missing value as empty text', () => {
      renderRule({ if: [{ '==': [{ substr: [{ var: 'note' }, 0, 3] }, ''] }, 'hidden', 'default'] })
      expectHidden()
    })

    it('counts substr positions in characters', () => {
      renderRule({ if: [{ '==': [{ substr: ['😀abc', 1, 2] }, 'ab'] }, 'hidden', 'default'] })
      expectHidden()
    })

    it('finds a list in a list by value', () => {
      renderRule({ if: [{ in: [[1], [[1]]] }, 'hidden', 'default'] })
      expectHidden()
    })

    it('finds no JavaScript property through var', () => {
      renderRule({ if: [{ var: 'kind.length' }, 'hidden', 'default'] }, { kind: 'none' })
      expectShown()
    })

    it('writes a list into cat as its jsonb text', () => {
      renderRule({ if: [{ '==': [{ cat: [[1, 2]] }, '[1, 2]'] }, 'hidden', 'default'] })
      expectHidden()
    })

    it('orders text by code point', () => {
      renderRule({ if: [{ '<': ['😀', 'Ａ'] }, 'hidden', 'default'] })
      expectShown()
    })

    it('binds a let inside map to the element', () => {
      renderRule({ if: [{ '==': [{ map: [[1, 2], { let: ['x', { var: '' }, { var: 'x' }] }] }, [1, 2]] }, 'hidden', 'default'] })
      expectHidden()
    })

    it('never evaluates a let in a branch that is not taken', () => {
      renderRule({ if: [true, 'hidden', { let: ['n', { throw_error: ['not evaluated'] }, 'default'] }] })
      expectHidden()
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })
  })
})

describe('input_type_rule required is validated, not only drawn', () => {
  // The asset-tracker Sale Date rule: hidden unless state is sold, then required.
  // The control and its submit validator take the same `renderedInputMode`, so
  // the asterisk and the empty check cannot disagree.
  const saleDateRule = {
    if: [{ '==': [{ var: 'workflow_state' }, 'sold'] }, 'required', 'hidden'],
  }
  const schema: SchemaObject = {
    type: 'object',
    properties: {
      workflow_state: { type: 'string', format: 'text', title: 'State', inputMode: 'required' },
      sale_date: { type: 'string', format: 'date', title: 'Sale Date', input_type_rule: saleDateRule },
    },
  }

  it('hides sale date when state is not sold, and submit succeeds without it', async () => {
    const onSubmit = vi.fn()
    const user = userEvent.setup()
    render(
      <SchemaForm
        schema={schema}
        formMode="edit"
        initialValue={{ workflow_state: 'draft' }}
        onSubmit={onSubmit}
      />,
    )
    expect(screen.queryByLabelText(/^Sale Date/)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Submit' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
  })

  it('marks sale date required when state is sold, and refuses an empty value', async () => {
    const onSubmit = vi.fn()
    const user = userEvent.setup()
    render(
      <SchemaForm
        schema={schema}
        formMode="edit"
        initialValue={{ workflow_state: 'sold' }}
        onSubmit={onSubmit}
      />,
    )

    // The asterisk is the sighted mark; the sr-only "(required)" is in the name.
    expect(screen.getByRole('textbox', { name: /Sale Date.*\(required\)/ })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Submit' }))

    await waitFor(() => {
      expect(screen.getByText(/must not be empty/i)).toBeInTheDocument()
      expect(screen.getByRole('textbox', { name: /^Sale Date/ })).toHaveAttribute('aria-invalid', 'true')
    })
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('submits when state is sold and sale date is filled', async () => {
    const onSubmit = vi.fn()
    const user = userEvent.setup()
    render(
      <SchemaForm
        schema={schema}
        formMode="edit"
        initialValue={{ workflow_state: 'sold', sale_date: '2024-03-15' }}
        onSubmit={onSubmit}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'Submit' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      workflow_state: 'sold',
      sale_date: '2024-03-15',
    })
  })

  it('requires sale date after the state is changed to sold', async () => {
    const onSubmit = vi.fn()
    const user = userEvent.setup()
    render(
      <SchemaForm
        schema={schema}
        formMode="edit"
        initialValue={{ workflow_state: 'draft' }}
        onSubmit={onSubmit}
      />,
    )
    expect(screen.queryByLabelText(/^Sale Date/)).not.toBeInTheDocument()

    const state = screen.getByLabelText(/^State/)
    await user.clear(state)
    await user.type(state, 'sold')
    expect(screen.getByRole('textbox', { name: /^Sale Date/ })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Submit' }))
    await waitFor(() => {
      expect(screen.getByText(/must not be empty/i)).toBeInTheDocument()
    })
    expect(onSubmit).not.toHaveBeenCalled()
  })
})

describe('a rule that takes required away is validated and sent in the mode it set', () => {
  // `code` is declared required; the rule changes that once kind is `on`. Every
  // step of the save — the payload, the required list and the schema sem-schema
  // validates against — must follow the mode the field is in now: an empty field
  // the user can no longer fill must not block the save, and a disabled one is
  // never sent.
  function schemaWith(ruled: string, inRequiredList = false): SchemaObject {
    return {
      type: 'object',
      properties: {
        kind: { type: 'string', format: 'text', title: 'Kind' },
        code: {
          type: 'string',
          format: 'text',
          title: 'Code',
          inputMode: 'required',
          input_type_rule: { if: [{ '==': [{ var: 'kind' }, 'on'] }, ruled, 'required'] },
        },
      },
      ...(inRequiredList ? { required: ['code'] } : {}),
    } as SchemaObject
  }

  async function saveWith(schema: SchemaObject, formMode: 'edit' | 'create', code: string) {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(<SchemaForm schema={schema} formMode={formMode} initialValue={{ kind: '', code }} onSubmit={onSubmit} />)
    await user.type(screen.getByLabelText(/^Kind/), 'on')
    await user.click(screen.getByRole('button', { name: /submit/i }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    return onSubmit.mock.calls[0][0] as Record<string, unknown>
  }

  it.each([
    // Disabled is never sent; readonly and hidden are, as they always are.
    ['disabled', 'edit', { kind: 'on' }],
    ['readonly', 'edit', { kind: 'on', code: '' }],
    ['hidden', 'edit', { kind: 'on', code: '' }],
    // A create form draws neither readonly nor disabled and sends neither, and
    // leaves an empty optional field out.
    ['disabled', 'create', { kind: 'on' }],
    ['readonly', 'create', { kind: 'on' }],
    ['hidden', 'create', { kind: 'on' }],
  ] as const)('saves an empty required field a rule made %s in %s mode', async (ruled, formMode, expected) => {
    expect(await saveWith(schemaWith(ruled), formMode, '')).toEqual(expected)
  })

  it('saves when the field is also in the schema required list', async () => {
    expect(await saveWith(schemaWith('disabled', true), 'edit', '')).toEqual({ kind: 'on' })
  })

  it('does not send the value of a required field a rule disabled', async () => {
    expect(await saveWith(schemaWith('disabled'), 'edit', 'ABC')).toEqual({ kind: 'on' })
  })

  it('still refuses the empty field while the rule leaves it required', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(<SchemaForm schema={schemaWith('disabled')} formMode="edit" initialValue={{ kind: '', code: '' }} onSubmit={onSubmit} />)
    await user.type(screen.getByLabelText(/^Kind/), 'off')
    await user.click(screen.getByRole('button', { name: /submit/i }))
    await waitFor(() => expect(screen.getByText(/must not be empty/i)).toBeInTheDocument())
    expect(onSubmit).not.toHaveBeenCalled()
  })
})

describe('computed fields update when an input changes', () => {
  // The Northwind amount rule from order_details.computed_fields: qty × price × (1 − discount).
  const amountRule = {
    '*': [{ var: 'quantity' }, { var: 'unit_price' }, { '-': [1, { var: 'discount' }] }],
  }
  const orderLine = {
    type: 'object',
    table: { computed_fields: [{ name: 'amount', jsonlogic: amountRule }] },
    properties: {
      quantity: { type: 'number', format: 'double', title: 'Quantity' },
      unit_price: { type: 'number', format: 'double', title: 'Unit Price' },
      discount: { type: 'number', format: 'double', title: 'Discount' },
      amount: { type: 'number', format: 'double', title: 'Amount', inputMode: 'disabled' },
    },
  } as SchemaObject

  it('shows the stored amount on open, even when the rule would disagree', () => {
    render(
      <SchemaForm
        schema={orderLine}
        formMode="edit"
        initialValue={{ quantity: 2, unit_price: 10, discount: 0, amount: 99 }}
      />,
    )
    const amount = screen.getByLabelText(/^Amount/)
    expect(amount).toBeDisabled()
    expect(amount).toHaveValue('99')
  })

  it('recomputes amount when quantity changes', async () => {
    const user = userEvent.setup()
    render(
      <SchemaForm
        schema={orderLine}
        formMode="edit"
        initialValue={{ quantity: 2, unit_price: 10, discount: 0, amount: 20 }}
      />,
    )
    const quantity = screen.getByLabelText(/^Quantity/)
    const amount = screen.getByLabelText(/^Amount/)
    expect(amount).toHaveValue('20')

    await user.clear(quantity)
    await user.type(quantity, '3')

    await waitFor(() => expect(amount).toHaveValue('30'))
    expect(amount).toBeDisabled()
  })

  it('recomputes amount when unit price or discount changes', async () => {
    const user = userEvent.setup()
    render(
      <SchemaForm
        schema={orderLine}
        formMode="edit"
        initialValue={{ quantity: 2, unit_price: 10, discount: 0, amount: 20 }}
      />,
    )
    const amount = screen.getByLabelText(/^Amount/)

    await user.clear(screen.getByLabelText(/^Unit Price/))
    await user.type(screen.getByLabelText(/^Unit Price/), '5')
    await waitFor(() => expect(amount).toHaveValue('10'))

    await user.clear(screen.getByLabelText(/^Discount/))
    await user.type(screen.getByLabelText(/^Discount/), '0.5')
    await waitFor(() => expect(amount).toHaveValue('5'))
  })

  // As get_schema sends Northwind order_details: amount is ctype computed with
  // inputMode default, label a computed_label, and the order a rollup elsewhere.
  // A create form is where the live value matters most, so amount is drawn
  // there. A computed label never is, even one computed from typed inputs.
  const newOrderLine = {
    type: 'object',
    table: {
      computed_fields: [
        { name: 'amount', jsonlogic: amountRule },
        { name: 'label', jsonlogic: { cat: [{ var: 'quantity' }, ' × Chai'] } },
      ],
    },
    properties: {
      quantity: { type: 'number', format: 'double', title: 'Quantity', default: 0 },
      unit_price: { type: 'number', format: 'double', title: 'Unit Price', default: 0 },
      discount: { type: 'number', format: 'double', title: 'Discount', default: 0 },
      amount: { type: 'number', format: 'double', title: 'Amount', ctype: 'computed', inputMode: 'default', default: 0 },
      label: { type: 'string', format: 'text', title: 'Label', ctype: 'computed_label', inputMode: 'required' },
      line_count: { type: 'integer', format: 'int32', title: 'Line Count', ctype: 'rollup', inputMode: 'default' },
    },
  } as SchemaObject

  it('draws a computed field on a create form and computes it live, never draws a computed label, and sends neither', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(<SchemaForm schema={newOrderLine} formMode="create" onSubmit={onSubmit} />)

    const amount = screen.getByLabelText(/^Amount/)
    expect(amount).toBeDisabled()
    expect(screen.queryByLabelText(/^Label/)).not.toBeInTheDocument()
    // A rollup has no children to count before the save.
    expect(screen.queryByLabelText(/^Line Count/)).not.toBeInTheDocument()

    await user.clear(screen.getByLabelText(/^Quantity/))
    await user.type(screen.getByLabelText(/^Quantity/), '3')
    await user.clear(screen.getByLabelText(/^Unit Price/))
    await user.type(screen.getByLabelText(/^Unit Price/), '4')
    await waitFor(() => expect(amount).toHaveValue('12'))
    // Typing a value the label is computed from still does not draw it.
    expect(screen.queryByLabelText(/^Label/)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /submit/i }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty('amount')
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty('label')
  })
})

describe('computed fields with set_record use the referenced row', () => {
  beforeEach(async () => {
    await bootApp()
  })

  it('updates the label when quantity changes, from the referenced row', async () => {
    // A platform table on purpose: `modules` exists on every tenant, while a
    // domain table comes and goes with whatever the tenant is provisioned with.
    const res = await db('/modules?select=id,module_name&limit=1&order=id.asc')
    expect(res.ok).toBe(true)
    const [row] = (await res.json()) as Array<{ id: number; module_name: string }>
    expect(row?.module_name).toBeTruthy()

    const schema = {
      type: 'object',
      table: {
        computed_fields: [
          {
            name: 'label',
            jsonlogic: {
              set_record: [
                'm',
                'modules',
                { var: 'module_id' },
                { cat: [{ var: 'quantity' }, ' × ', { var: 'm.module_name' }] },
              ],
            },
          },
        ],
      },
      properties: {
        module_id: {
          type: 'integer',
          format: 'int32',
          title: 'Module',
          reference_table: 'modules',
          reference_table_id_column: 'id',
        },
        quantity: { type: 'number', format: 'double', title: 'Quantity' },
        label: { type: 'string', format: 'text', title: 'Label', inputMode: 'disabled' },
      },
    } as SchemaObject

    const user = userEvent.setup()
    render(
      <AppHarness>
        <SchemaForm
          schema={schema}
          formMode="edit"
          initialValue={{ module_id: row.id, quantity: 2, label: `2 × ${row.module_name}` }}
        />
      </AppHarness>,
    )

    const quantity = screen.getByLabelText(/^Quantity/)
    const label = screen.getByLabelText(/^Label/)
    expect(label).toBeDisabled()
    expect(label).toHaveValue(`2 × ${row.module_name}`)

    await user.clear(quantity)
    await user.type(quantity, '4')

    await waitFor(() => expect(label).toHaveValue(`4 × ${row.module_name}`))
  })
})

describe('a SQL date default starts the form with the date it stands for', () => {
  // Northwind orders.order_date: get_schema passes the column default through as
  // the SQL `CURRENT_DATE`. Seeded as text, the picker looked empty and the save
  // failed "must match format date"; shipped_date, defaulting to "", did not.
  const orderDates: SchemaObject = {
    type: 'object',
    properties: {
      order_date: { type: 'string', format: 'date', title: 'Order Date', default: 'CURRENT_DATE', inputMode: 'default' },
      shipped_date: { type: 'string', format: 'date', title: 'Shipped Date', default: '', inputMode: 'default' },
    },
  }

  it('shows today in the picker and saves it', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(<SchemaForm schema={orderDates} formMode="create" onSubmit={onSubmit} />)

    expect(screen.getByLabelText(/^Order Date/)).not.toHaveValue('')
    expect(screen.getByLabelText(/^Shipped Date/)).toHaveValue('')

    await user.click(screen.getByRole('button', { name: /submit/i }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    // UTC, as the server evaluates CURRENT_DATE.
    expect(onSubmit.mock.calls[0][0].order_date).toBe(new Date().toISOString().slice(0, 10))
    expect(screen.queryByText(/must match format/)).not.toBeInTheDocument()
  })

  it('keeps the stored date of an existing record', () => {
    render(<SchemaForm schema={orderDates} formMode="edit" initialValue={{ order_date: '2024-07-04', shipped_date: '' }} />)
    expect(screen.getByLabelText(/^Order Date/)).toHaveValue('July 4th, 2024')
  })
})

describe('a CURRENT_USER default on a reference to users is the signed-in user', () => {
  beforeEach(async () => {
    await bootApp()
  })
  afterEach(() => {
    setRuleUser(null)
  })

  // Northwind categories.owner: get_schema hands the default over as the text
  // `CURRENT_USER`, and the column default is rbac.user_id_or_null(). `users` is
  // a platform table, so the reference resolves on every tenant.
  const schema = {
    type: 'object',
    properties: {
      owner: {
        type: 'integer',
        format: 'reference',
        title: 'Owner',
        default: 'CURRENT_USER',
        inputMode: 'default',
        reference_table: 'users',
        reference_table_id_column: 'id',
        reference_table_label_column: 'display_name',
      },
    },
  } as SchemaObject

  it('starts the field with the user get_userinfo names, and saves that id', async () => {
    const me = await callRpc<{ user_id: number; display_name: string }>('get_userinfo', {}, testToken())
    expect(me.user_id).toEqual(expect.any(Number))

    const user = userEvent.setup()
    const onSubmit = vi.fn()
    // ProtectedRoute, as in the app: it renders the form once get_userinfo has
    // answered, which is what puts the user id in reach of the seeding.
    render(
      <AppHarness>
        <ProtectedRoute>
          <TooltipProvider>
            <SchemaForm schema={schema} formMode="create" onSubmit={onSubmit} />
          </TooltipProvider>
        </ProtectedRoute>
      </AppHarness>,
    )

    // The trigger names the user once the referenced row has arrived; its
    // record link carries the id. Both are awaited, and separately: the link
    // renders only once a SECOND request, get_schema for users, has answered
    // (InputReference), and the two race — the link was missing on CI when the
    // row came first.
    const owner = await screen.findByRole('combobox', { name: /^Owner/ })
    await waitFor(() => expect(owner).toHaveTextContent(me.display_name))
    expect(await screen.findByRole('link', { name: 'Open User in a new tab' })).toHaveAttribute('href', `/admin/users/${me.user_id}`)

    await user.click(screen.getByRole('button', { name: /submit/i }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit.mock.calls[0][0].owner).toBe(me.user_id)
  })
})

describe('a model default becomes a form value, or stays out of the INSERT', () => {
  // Every default the backend writes into the DDL bare, or as a literal
  // (quote_default_value in the backend's 0160_dd_functions.sql), next to one
  // the browser cannot compute.
  const defaults: SchemaObject = {
    type: 'object',
    properties: {
      token: { type: 'string', format: 'uuid', title: 'Token', default: 'gen_random_uuid()', inputMode: 'default' },
      origin: { type: 'string', format: 'text', title: 'Origin', default: "'user'::text", inputMode: 'default' },
      units: { type: 'integer', format: 'int32', title: 'Units', default: '10', inputMode: 'default' },
      seq: { type: 'integer', format: 'int64', title: 'Seq', default: "nextval('seq'::regclass)", inputMode: 'default' },
      owner: { type: 'string', format: 'text', title: 'Owner', default: 'CURRENT_USER', inputMode: 'default' },
      at: { type: 'string', format: 'date', title: 'At', default: 'CURRENT_TIME', inputMode: 'default' },
    },
  }
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

  it('seeds what the browser can compute and leaves the rest empty and unsent', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(<SchemaForm schema={defaults} formMode="create" onSubmit={onSubmit} />)

    expect((screen.getByLabelText(/^Token/) as HTMLInputElement).value).toMatch(UUID)
    expect(screen.getByLabelText(/^Origin/)).toHaveValue('user')
    expect(screen.getByLabelText(/^Units/)).toHaveValue('10')
    expect(screen.getByLabelText(/^Seq/)).toHaveValue('')
    expect(screen.getByLabelText(/^Owner/)).toHaveValue('')
    expect(screen.getByLabelText(/^At$/)).toHaveValue('')

    await user.click(screen.getByRole('button', { name: /submit/i }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    const sent = onSubmit.mock.calls[0][0]
    expect(sent.token).toMatch(UUID)
    expect(sent).toMatchObject({ origin: 'user', units: 10 })
    // Left out, so the column default applies; a typed empty would be null.
    expect(Object.keys(sent)).not.toContain('seq')
    expect(Object.keys(sent)).not.toContain('owner')
    expect(Object.keys(sent)).not.toContain('at')
  })

  it('keeps one uuid for the life of the form', async () => {
    const user = userEvent.setup()
    render(<SchemaForm schema={defaults} formMode="create" />)
    const token = (screen.getByLabelText(/^Token/) as HTMLInputElement).value
    await user.type(screen.getByLabelText(/^Origin/), 's')
    expect(screen.getByLabelText(/^Token/)).toHaveValue(token)
  })

  it('sends a computed default the user emptied as null: what the user sees is what is saved', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(<SchemaForm schema={defaults} formMode="create" onSubmit={onSubmit} />)

    await user.clear(screen.getByLabelText(/^Token/))
    await user.click(screen.getByRole('button', { name: /submit/i }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit.mock.calls[0][0]).toHaveProperty('token', null)
  })

  it('sends an emptied field of an existing record, whatever its default', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(
      <SchemaForm
        schema={defaults}
        formMode="edit"
        initialValue={{ token: crypto.randomUUID(), origin: 'x', units: 1, seq: 7, owner: 'y', at: '' }}
        onSubmit={onSubmit}
      />,
    )
    await user.click(screen.getByRole('button', { name: /submit/i }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit.mock.calls[0][0]).toHaveProperty('at', null)
  })

  it('saves the value of a JSON default for an empty JSON editor, not its text', async () => {
    // entities.computed_fields: get_schema sends the default as the text "[]".
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    const rules: SchemaObject = {
      type: 'object',
      properties: {
        computed_fields: { format: 'jsonlogic', title: 'Computed Fields', default: '[]', inputMode: 'default' },
      },
    }
    render(<SchemaForm schema={rules} formMode="edit" initialValue={{ computed_fields: '' }} onSubmit={onSubmit} />)
    await user.click(screen.getByRole('button', { name: /submit/i }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit.mock.calls[0][0].computed_fields).toEqual([])
  })
})

describe('a rule that cannot run says so under its field, without blocking the save', () => {
  function rules(codeRule: unknown, totalRule?: unknown): SchemaObject {
    return {
      type: 'object',
      table: { table_name: 'vitest_rules', computed_fields: totalRule ? [{ name: 'total', jsonlogic: totalRule }] : [] },
      properties: {
        kind: { type: 'string', format: 'text', title: 'Kind' },
        code: { type: 'string', format: 'text', title: 'Code', ...(codeRule ? { input_type_rule: codeRule } : {}) },
        total: { type: 'string', format: 'text', title: 'Total', ctype: 'computed', inputMode: 'default' },
      },
    } as SchemaObject
  }

  it('shows an input_type_rule operator the browser cannot run, keeps the static mode, and saves', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(
      <SchemaForm
        schema={rules({ if: [{ is_raci_actor: ['orders', 'approved', 'accountable'] }, 'hidden', 'default'] })}
        formMode="create"
        onSubmit={onSubmit}
      />,
    )

    expect(screen.getByLabelText(/^Code/)).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('is_raci_actor cannot run in the browser.')

    await user.type(screen.getByLabelText(/^Kind/), 'a')
    await user.click(screen.getByRole('button', { name: /submit/i }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
  })

  it('shows an input_type_rule that returns no input mode, and keeps the static mode', () => {
    render(<SchemaForm schema={rules({ cat: ['ed', 'it'] })} formMode="create" />)

    expect(screen.getByLabelText(/^Code/)).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('The rule returned "edit", which is not an input mode.')
  })

  it('shows a computed field operator the browser cannot run once an input changes', async () => {
    const user = userEvent.setup()
    render(<SchemaForm schema={rules(undefined, { has_consultation: ['orders', 'approved', { var: 'id' }] })} formMode="create" />)

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await user.type(screen.getByLabelText(/^Kind/), 'a')
    expect(await screen.findByRole('alert')).toHaveTextContent('has_consultation cannot run in the browser.')
  })

  it('shows the throw_error of a computed field as the server words it', async () => {
    // A rule author's message is a fixture, not a string the app ships.
    disableCollector()
    const user = userEvent.setup()
    render(
      <SchemaForm
        schema={rules(undefined, { throw_error: ['Order ${id} is already shipped', '99017', ['id', 7]] })}
        formMode="create"
      />,
    )

    await user.type(screen.getByLabelText(/^Kind/), 'a')
    expect(await screen.findByRole('alert')).toHaveTextContent('Order 7 is already shipped')
  })

  it('clears the error once the rule runs again', async () => {
    const user = userEvent.setup()
    render(
      <SchemaForm
        schema={rules(undefined, { if: [{ '==': [{ var: 'kind' }, 'x'] }, { is_raci_actor: ['orders', 'approved', 'accountable'] }, 'ok'] })}
        formMode="create"
      />,
    )

    await user.type(screen.getByLabelText(/^Kind/), 'x')
    expect(await screen.findByRole('alert')).toHaveTextContent('is_raci_actor cannot run in the browser.')
    await user.type(screen.getByLabelText(/^Kind/), 'y')
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    expect(screen.getByLabelText(/^Total/)).toHaveValue('ok')
  })

  it('shows no rule error on a view', () => {
    render(<SchemaForm schema={rules({ cat: ['ed', 'it'] })} formMode="view" initialValue={{ kind: 'a', code: 'b' }} />)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('a literal input_type_rule is evaluated, as the server saves one', () => {
  function withCodeRule(rule: unknown): SchemaObject {
    return {
      type: 'object',
      properties: {
        kind: { type: 'string', format: 'text', title: 'Kind' },
        code: { type: 'string', format: 'text', title: 'Code', input_type_rule: rule },
      },
    } as SchemaObject
  }

  it('hides a field whose rule is "hidden"', () => {
    render(<SchemaForm schema={withCodeRule('hidden')} formMode="create" />)
    expect(screen.getByLabelText(/^Kind/)).toBeInTheDocument()
    expect(screen.queryByLabelText(/^Code/)).not.toBeInTheDocument()
  })

  it('requires a field whose rule is "required"', () => {
    render(<SchemaForm schema={withCodeRule('required')} formMode="create" />)
    expect(screen.getByRole('textbox', { name: /Code.*\(required\)/ })).toBeInTheDocument()
  })

  it('reads the empty object as no rule', () => {
    render(<SchemaForm schema={withCodeRule({})} formMode="create" />)
    expect(screen.getByLabelText(/^Code/)).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: /Code.*\(required\)/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows a literal that is no input mode under its field, and keeps the static mode', () => {
    render(<SchemaForm schema={withCodeRule(5)} formMode="create" />)
    expect(screen.getByLabelText(/^Code/)).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('The rule returned 5, which is not an input mode.')
  })
})

describe('an input_type_rule with set_record uses the referenced row', () => {
  beforeEach(async () => {
    await bootApp()
  })

  it('applies the rule once the row has arrived', async () => {
    // A platform table on purpose: `modules` exists on every tenant.
    const res = await db('/modules?select=id,module_name&limit=1&order=id.asc')
    expect(res.ok).toBe(true)
    const [row] = (await res.json()) as Array<{ id: number; module_name: string }>

    const schema = {
      type: 'object',
      properties: {
        module_id: { type: 'integer', format: 'int32', title: 'Module', reference_table: 'modules', reference_table_id_column: 'id' },
        note: {
          type: 'string',
          format: 'text',
          title: 'Note',
          input_type_rule: {
            set_record: ['m', 'modules', { var: 'module_id' }, { if: [{ '==': [{ var: 'm.module_name' }, row.module_name] }, 'hidden', 'default'] }],
          },
        },
      },
    } as SchemaObject

    render(
      <AppHarness>
        <SchemaForm schema={schema} formMode="edit" initialValue={{ module_id: row.id, note: '' }} />
      </AppHarness>,
    )

    await waitFor(() => expect(screen.queryByLabelText(/^Note/)).not.toBeInTheDocument())
  })

  it('fetches a row whose id comes from another row, once that row has arrived', async () => {
    const res = await db('/modules?select=id,module_name&limit=2&order=id.asc')
    expect(res.ok).toBe(true)
    const [first, second] = (await res.json()) as Array<{ id: number; module_name: string }>
    expect(second).toBeDefined()

    // The inner id is computed from the outer row, so the second row can only be
    // asked for once the first has arrived.
    const innerId = { '-': [{ var: 'm.id' }, first.id - second.id] }
    const schema = {
      type: 'object',
      properties: {
        module_id: { type: 'integer', format: 'int32', title: 'Module', reference_table: 'modules', reference_table_id_column: 'id' },
        note: {
          type: 'string',
          format: 'text',
          title: 'Note',
          input_type_rule: {
            set_record: [
              'm',
              'modules',
              { var: 'module_id' },
              { set_record: ['n', 'modules', innerId, { if: [{ '==': [{ var: 'n.module_name' }, second.module_name] }, 'hidden', 'default'] }] },
            ],
          },
        },
      },
    } as SchemaObject

    render(
      <AppHarness>
        <SchemaForm schema={schema} formMode="edit" initialValue={{ module_id: first.id, note: '' }} />
      </AppHarness>,
    )

    await waitFor(() => expect(screen.queryByLabelText(/^Note/)).not.toBeInTheDocument())
  })
})

describe('computed fields get $old and $mode, as the server gives them', () => {
  const schema = {
    type: 'object',
    table: {
      computed_fields: [
        { name: 'changed', jsonlogic: { if: [{ value_changed: 'status' }, 'yes', 'no'] } },
        { name: 'mode', jsonlogic: { var: '$mode' } },
      ],
    },
    properties: {
      status: { type: 'string', format: 'text', title: 'Status' },
      changed: { type: 'string', format: 'text', title: 'Changed', ctype: 'computed', inputMode: 'default' },
      mode: { type: 'string', format: 'text', title: 'Mode', ctype: 'computed', inputMode: 'default' },
    },
  } as SchemaObject

  it('on an existing record: $old is the stored row and $mode update', async () => {
    const user = userEvent.setup()
    render(<SchemaForm schema={schema} formMode="edit" initialValue={{ status: 'open', changed: '', mode: '' }} />)

    await user.type(screen.getByLabelText(/^Status/), 'x')
    await waitFor(() => expect(screen.getByLabelText(/^Changed/)).toHaveValue('yes'))
    expect(screen.getByLabelText(/^Mode/)).toHaveValue('update')

    await user.type(screen.getByLabelText(/^Status/), '{Backspace}')
    await waitFor(() => expect(screen.getByLabelText(/^Changed/)).toHaveValue('no'))
  })

  it('on a new record: no $old, and $mode insert', async () => {
    const user = userEvent.setup()
    render(<SchemaForm schema={schema} formMode="create" />)

    await user.type(screen.getByLabelText(/^Status/), 'open')
    await waitFor(() => expect(screen.getByLabelText(/^Mode/)).toHaveValue('insert'))
    expect(screen.getByLabelText(/^Changed/)).toHaveValue('yes')
  })
})

