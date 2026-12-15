import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import userEvent from '@testing-library/user-event'
import { screen, waitFor, within } from '@testing-library/react'
import { bootApp, renderInApp } from '@/test/appHarness'
import { PREFIX, db, deleteVitestModules, moduleFixture } from '@/test/moduleFixture'
import { chooseRowMenuItem, findRow } from '@/test/menu'
import { testToken } from '@/test/session'
import { disableCollector } from '@/i18n/missing'
import { callRpc } from '@/lib/apiClient'
import type { EntityMetadata } from '@/types/metadata'
import { childRelationsForForm } from '@/lib/childRelations'
import { EntityView } from './EntityView'

/**
 * The generic entity page's delete path, with no customization.
 *
 * Its counterpart is `admin/Modules.test.tsx`, which swaps the dialog through
 * `renderDeleteConfirmation`. This one pins that nothing changed for every
 * other table: Delete in a row's menu still opens the generic
 * ConfirmDeleteDialog, Cancel deletes nothing and gives focus back to the row's
 * menu button. The `modules` table is used only because its rows are the
 * repo's cleanup-safe fixture (`src/test/moduleFixture.ts`).
 */

describe('EntityView — the generic delete confirmation', () => {
  let fixture: ReturnType<typeof moduleFixture>
  let metadata: EntityMetadata

  beforeEach(async () => {
    await bootApp()
    // The fixture's name and description must not reach the language index.
    disableCollector()
    fixture = moduleFixture('EntityView.test.tsx')
    const res = await db('/modules', { method: 'POST', body: JSON.stringify(fixture) })
    expect(res.ok).toBe(true)
    metadata = await callRpc<EntityMetadata>('get_schema', { p_table_name: 'modules' }, testToken())
  })

  afterEach(async () => {
    // Unconditional, so a test that threw before its own cleanup still gets one.
    await deleteVitestModules()
  })

  it('opens the generic dialog, and Cancel deletes nothing', async () => {
    const ui = userEvent.setup()
    renderInApp(<EntityView moduleId="admin" table_name="modules" recordId="" metadata={metadata} />)
    // Delete is gated on the same permission as "Add Module"; see Modules.test.tsx.
    await screen.findByRole('button', { name: 'Add Module' })

    await chooseRowMenuItem(ui, fixture.module_name, 'Delete')

    const dialog = await screen.findByRole('alertdialog', { name: 'Delete Module' })
    // <strong> splits the sentence across text nodes, so the whole of it is
    // asserted on the dialog rather than looked up with findByText.
    expect(dialog).toHaveTextContent(
      `Are you sure you want to delete ${fixture.module_name}? This action cannot be undone.`,
    )
    expect(within(dialog).queryByLabelText('Module slug')).not.toBeInTheDocument()

    await ui.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    const trigger = within(await findRow(fixture.module_name)).getByRole('button', { name: 'Open menu' })
    await waitFor(() => expect(trigger).toHaveFocus())
    const rows = (await (await db(`/modules?module_slug=eq.${fixture.module_slug}`)).json()) as unknown[]
    expect(rows).toHaveLength(1)
  })

  it('uses addLabel on the add button when the override supplies one', async () => {
    renderInApp(
      <EntityView moduleId="admin" table_name="modules" recordId="" metadata={metadata} addLabel="Add Agent" />,
    )
    expect(await screen.findByRole('button', { name: 'Add Agent' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Add Module' })).not.toBeInTheDocument()
  })

  it('right-aligns the numeric Id column in the real grid', async () => {
    renderInApp(<EntityView moduleId="admin" table_name="modules" recordId="" metadata={metadata} />)
    await screen.findByRole('button', { name: 'Add Module' })
    await findRow(fixture.module_name)

    const title = await screen.findByRole('button', { name: /^id$/i })
    const idHeader = title.closest('th')
    expect(idHeader).toBeTruthy()
    expect(getComputedStyle(idHeader!).textAlign).toBe('right')
    expect(getComputedStyle(title).textAlign).toBe('right')
    expect(idHeader!.getBoundingClientRect().width).toBeLessThanOrEqual(160)
  })
})

/**
 * Where a record opens. `modules` has no children and 30 fields, so in `auto`
 * it opens in the sidebar, wide on this project's 1280px viewport; `roles` has
 * children, so in `auto` it opens on the standalone page. Every entity on the
 * test tenant is `auto` — the explicit `sidebar` case sets the one field the
 * component reads on the real schema, and the attachables case adds the one
 * array it reads to `modules`, which has no children to send it there anyway.
 */
describe('EntityView — edit_mode', () => {
  let fixture: ReturnType<typeof moduleFixture>
  let modules: EntityMetadata

  beforeEach(async () => {
    await bootApp()
    disableCollector()
    fixture = moduleFixture('EntityView.test.tsx')
    const res = await db('/modules', { method: 'POST', body: JSON.stringify(fixture) })
    expect(res.ok).toBe(true)
    modules = await callRpc<EntityMetadata>('get_schema', { p_table_name: 'modules' }, testToken())
  })

  afterEach(async () => {
    await deleteVitestModules()
  })

  async function openFixtureRecord(metadata: EntityMetadata) {
    const ui = userEvent.setup()
    renderInApp(
      <EntityView moduleId="admin" table_name="modules" recordId="" metadata={metadata} />,
      { initialEntries: ['/admin/modules'], anyPath: true },
    )
    const link = within(await findRow(fixture.module_name)).getByRole('link', { name: fixture.module_name })
    expect(link.getAttribute('href')).toMatch(/^\/admin\/modules\/[^/]+$/)
    await ui.click(link)
    const sheet = await screen.findByRole('dialog')
    // Measured once the Sheet has finished opening, never polled: a polled
    // `> 540` matched some frame of the opening and passed against the 540px
    // sidebar.
    await waitFor(() => {
      expect(sheet).toHaveAttribute('data-side', 'right')
      expect(sheet).toHaveAttribute('data-open')
      expect(sheet).not.toHaveAttribute('data-starting-style')
    })
    // Dropping `data-starting-style` STARTS the 200ms slide-in; it does not end
    // it. Mid-slide the box still carries a translate, and getBoundingClientRect
    // reports the transformed box: 900.0000610351562 under full-suite load.
    await Promise.all(sheet.getAnimations().map((animation) => animation.finished))
    return sheet.getBoundingClientRect().width
  }

  it('auto without children opens the wide sidebar when the form has many fields', async () => {
    expect(modules.table?.edit_mode || 'auto').toBe('auto')
    expect(modules.children ?? []).toHaveLength(0)
    expect(Object.keys(modules.properties ?? {}).length).toBeGreaterThan(10)

    const width = await openFixtureRecord(modules)
    expect(width).toBe(900)
  })

  it('sidebar follows the same wide/narrow rule as auto', async () => {
    const width = await openFixtureRecord({ ...modules, table: { ...modules.table!, edit_mode: 'sidebar' } })
    expect(width).toBe(900)
  })

  it('auto with children opens the record on the standalone page', async () => {
    const roles = await callRpc<EntityMetadata>('get_schema', { p_table_name: 'roles' }, testToken())
    expect(roles.table?.edit_mode || 'auto').toBe('auto')
    expect(roles.children?.length).toBeGreaterThan(0)

    const ui = userEvent.setup()
    const { router } = renderInApp(
      <EntityView moduleId="admin" table_name="roles" recordId="" metadata={roles} />,
      { initialEntries: ['/admin/roles'], anyPath: true },
    )
    const link = await waitFor(() => {
      const found = screen
        .getAllByRole('link')
        .find((a) => /^\/admin\/roles\/[^/]+\/view$/.test(a.getAttribute('href') ?? ''))
      expect(found).toBeTruthy()
      return found!
    })
    await ui.click(link)

    await waitFor(() => expect(router.history.location.pathname).toMatch(/^\/admin\/roles\/[^/]+\/view$/))
    // The page, not an overlay: the record's child buttons are on it and no dialog opened.
    // Permissions is a multi-reference field, so that junction's child button is omitted.
    const shown = childRelationsForForm(roles)
    expect(shown.length).toBeGreaterThan(0)
    await screen.findByRole('button', { name: `${shown[0].plural_label_parent || shown[0].plural_label}...` })
    expect(screen.queryByRole('button', { name: 'Permissions...' })).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('auto with attachables opens the record on the standalone page', async () => {
    expect(modules.table?.edit_mode || 'auto').toBe('auto')
    expect(modules.children ?? []).toHaveLength(0)
    const withAttachables: EntityMetadata = {
      ...modules,
      attachables: [{ entity_name: 'notes', singular_label: 'Note', plural_label: 'Notes' }],
    }

    const ui = userEvent.setup()
    const { router } = renderInApp(
      <EntityView moduleId="admin" table_name="modules" recordId="" metadata={withAttachables} />,
      { initialEntries: ['/admin/modules'], anyPath: true },
    )
    const link = within(await findRow(fixture.module_name)).getByRole('link', { name: fixture.module_name })
    expect(link.getAttribute('href')).toMatch(/^\/admin\/modules\/[^/]+\/view$/)
    await ui.click(link)

    await waitFor(() => expect(router.history.location.pathname).toMatch(/^\/admin\/modules\/[^/]+\/view$/))
    // The page, not an overlay: the attachables tab is on it and no dialog opened.
    await screen.findByRole('tab', { name: 'Notes' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('auto with an empty attachables array still opens the sidebar', async () => {
    const width = await openFixtureRecord({ ...modules, attachables: [] })
    expect(width).toBe(900)
  })
})

/**
 * A child button on the standalone page saves the record and opens that child,
 * filtered to it. Editing an existing record always did; a new record has no id
 * until the save returns, and the page used to give up and go back to the grid.
 * `roles` is `_core`, so it is on every backend, and it has children.
 */
describe('EntityView — the standalone create page', () => {
  const roleName = `${PREFIX}role_${crypto.randomUUID().slice(0, 8)}`

  beforeEach(async () => {
    await bootApp()
    disableCollector()
  })

  afterEach(async () => {
    await db(`/roles?role_name=eq.${encodeURIComponent(roleName)}`, { method: 'DELETE' })
  })

  it('opens the child for the record it just created, as editing does', async () => {
    const roles = await callRpc<EntityMetadata>('get_schema', { p_table_name: 'roles' }, testToken())
    const [child] = childRelationsForForm(roles)
    expect(child).toBeDefined()
    const childButton = `${child!.plural_label_parent || child!.plural_label}...`
    const roleNameLabel = String(roles.properties?.role_name?.title ?? 'role_name')

    const ui = userEvent.setup()
    const { router } = renderInApp(
      <EntityView moduleId="admin" table_name="roles" recordId="" metadata={roles} />,
      { initialEntries: ['/admin/roles/new'], anyPath: true },
    )

    await ui.type(await screen.findByLabelText(new RegExp(`^${roleNameLabel}`)), roleName)
    await ui.click(screen.getByRole('button', { name: childButton }))

    const created = await waitFor(async () => {
      const rows = (await (await db(`/roles?select=id&role_name=eq.${encodeURIComponent(roleName)}`)).json()) as { id: unknown }[]
      expect(rows).toHaveLength(1)
      return rows[0]
    })
    await waitFor(() => {
      expect(router.history.location.pathname).toBe(`/admin/${child!.id.split('.')[0]}`)
      const search = new URLSearchParams(router.history.location.search)
      expect(search.get('_pf')).toBe(child!.id)
      expect(search.get('_pv')).toBe(String(created.id))
    })
  })
})

describe('EntityView — existing records open in view', () => {
  let fixture: ReturnType<typeof moduleFixture>
  let metadata: EntityMetadata
  let recordId: string
  let nameLabel: string

  beforeEach(async () => {
    await bootApp()
    disableCollector()
    fixture = moduleFixture('EntityView.view-mode.test.tsx')
    const res = await db('/modules', { method: 'POST', body: JSON.stringify(fixture) })
    expect(res.ok).toBe(true)
    const created = (await res.json()) as Array<Record<string, unknown>>
    metadata = await callRpc<EntityMetadata>('get_schema', { p_table_name: 'modules' }, testToken())
    const idColumn = metadata.table?.id_column || 'id'
    recordId = String(created[0][idColumn])
    nameLabel = String(metadata.properties?.module_name?.title ?? 'Module name')
  })

  afterEach(async () => {
    await deleteVitestModules()
  })

  it('opens a standalone record in view and switches to edit when permitted', async () => {
    const pageMeta: EntityMetadata = {
      ...metadata,
      table: { ...metadata.table!, edit_mode: 'page' },
    }
    const ui = userEvent.setup()
    const { router } = renderInApp(
      <EntityView moduleId="admin" table_name="modules" recordId={recordId} metadata={pageMeta} />,
      { initialEntries: [`/admin/modules/${recordId}/view`], anyPath: true },
    )

    await screen.findByLabelText(new RegExp(`^${nameLabel}`))
    expect(screen.queryByRole('button', { name: 'Submit' })).not.toBeInTheDocument()
    await ui.click(await screen.findByRole('button', { name: 'Edit' }))

    await waitFor(() => expect(router.history.location.pathname).toBe(`/admin/modules/${recordId}/edit`))
    expect(await screen.findByRole('button', { name: 'Submit' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument()
  })

  it('renders view only, with no Edit switch, when the user cannot edit', async () => {
    const locked: EntityMetadata = {
      ...metadata,
      table: { ...metadata.table!, edit_mode: 'page', edit_permission: 'nope.edit' },
    }
    renderInApp(
      <EntityView moduleId="admin" table_name="modules" recordId={recordId} metadata={locked} />,
      { initialEntries: [`/admin/modules/${recordId}/view`], anyPath: true },
    )

    await screen.findByLabelText(new RegExp(`^${nameLabel}`))
    expect(screen.queryByRole('button', { name: 'Submit' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument()
  })

  it('opens an overlay record in view and switches to edit when permitted', async () => {
    const ui = userEvent.setup()
    const { router } = renderInApp(
      <EntityView moduleId="admin" table_name="modules" recordId="" metadata={metadata} />,
      { initialEntries: [`/admin/modules/${recordId}`], anyPath: true },
    )

    const sheet = await screen.findByRole('dialog')
    await waitFor(() => {
      expect(sheet).toHaveAttribute('data-open')
      expect(sheet).not.toHaveAttribute('data-starting-style')
    })
    await within(sheet).findByLabelText(new RegExp(`^${nameLabel}`))
    expect(within(sheet).queryByRole('button', { name: 'Submit' })).not.toBeInTheDocument()
    await ui.click(within(sheet).getByRole('button', { name: 'Edit' }))

    await waitFor(() => expect(router.history.location.pathname).toBe(`/admin/modules/${recordId}/edit`))
    expect(await within(sheet).findByRole('button', { name: 'Submit' })).toBeInTheDocument()
    expect(within(sheet).queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument()
  })
})

describe('EntityView — multi-reference child buttons', () => {
  beforeEach(async () => {
    await bootApp()
  })

  it('omits Targets and Attachables on an entity form, and keeps Fields', async () => {
    const entities = await callRpc<EntityMetadata>('get_schema', { p_table_name: 'entities' }, testToken())
    renderInApp(
      <EntityView moduleId="admin" table_name="entities" recordId="customers" metadata={entities} />,
      { initialEntries: ['/admin/entities/customers/view'], anyPath: true },
    )
    expect(await screen.findByRole('button', { name: 'Fields...' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Targets...' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Attachables...' })).not.toBeInTheDocument()
  })
})
