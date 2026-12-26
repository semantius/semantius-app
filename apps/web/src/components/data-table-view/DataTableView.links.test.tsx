import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { screen, within } from '@testing-library/react'
import { EntityView } from '@/components/views/EntityView'
import { bootApp, renderInApp } from '@/test/appHarness'
import { PREFIX, db } from '@/test/moduleFixture'
import { findRow } from '@/test/menu'
import { testToken } from '@/test/session'
import { disableCollector } from '@/i18n/missing'
import { callRpc } from '@/lib/apiClient'
import type { EntityMetadata } from '@/types/metadata'

/**
 * Grid links: the label column is a record link without looking like an
 * external URL; format `url` (and `email`) wrap only the value text.
 *
 * Northwind suppliers have both a company name (the label) and a homepage
 * (`format: url`).
 */

type SupplierRow = { id: number; company_name: string; homepage: string }

describe('DataTableView — record label vs url cells', () => {
  let metadata: EntityMetadata
  let row: SupplierRow | undefined
  const companyName = `${PREFIX}links_${crypto.randomUUID().slice(0, 8)}`
  const homepage = `https://example.com/${crypto.randomUUID().slice(0, 8)}`

  beforeEach(async () => {
    await bootApp()
    disableCollector()
    metadata = await callRpc<EntityMetadata>('get_schema', { p_table_name: 'suppliers' }, testToken())
    expect(metadata.properties?.homepage?.format).toBe('url')
    const res = await db('/suppliers', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ company_name: companyName, homepage }),
    })
    expect(res.ok, await res.clone().text()).toBe(true)
    const [created] = (await res.json()) as SupplierRow[]
    row = created
  })

  afterEach(async () => {
    if (row) await db(`/suppliers?id=eq.${row.id}`, { method: 'DELETE' })
  })

  it('does not underline the company name, and makes the homepage the link', async () => {
    renderInApp(
      <EntityView moduleId="nwind" table_name="suppliers" recordId="" metadata={metadata} />,
      { initialEntries: ['/nwind/suppliers'], anyPath: true },
    )
    const tr = await findRow(companyName)

    const nameLink = within(tr).getByRole('link', { name: companyName })
    expect(nameLink.getAttribute('href')).toMatch(/^\/nwind\/suppliers\/[^/]+$/)
    expect(nameLink.className).toMatch(/no-underline/)
    expect(nameLink.className).not.toMatch(/hover:underline/)

    const site = within(tr).getByRole('link', { name: homepage })
    expect(site).toHaveAttribute('href', homepage)
    expect(site).toHaveAttribute('target', '_blank')
    expect(site.className).toMatch(/hover:underline/)
    expect(site).not.toBe(nameLink)
  })
})
