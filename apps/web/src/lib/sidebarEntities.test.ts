import { describe, it, expect, beforeAll } from 'vitest'
import { translate } from '@/i18n'
import { initConfig } from '@/lib/config'
import { db } from '@/test/moduleFixture'
import {
  CORE_MODULE_NAME,
  sidebarEntitiesQuery,
  sidebarSortKey,
  sortSidebarEntities,
} from './sidebarEntities'

async function entities(query: string): Promise<Record<string, unknown>[]> {
  const res = await db(`/entities?${query}`)
  expect(res.status).toBe(200)
  return res.json()
}

async function modules(): Promise<{ id: number; module_name: string }[]> {
  const res = await db('/modules?select=id,module_name')
  expect(res.status).toBe(200)
  return res.json()
}

describe('sidebarEntitiesQuery', () => {
  beforeAll(async () => {
    await initConfig()
  })

  it('hides attachables only in the query for _core', () => {
    expect(sidebarEntitiesQuery(1, CORE_MODULE_NAME)).toContain('is_attachable=not.is.true')
    expect(sidebarEntitiesQuery(1, 'nwind')).not.toContain('is_attachable')
    expect(sidebarEntitiesQuery(1, 'nwind')).toContain('is_child=not.is.true')
  })

  // Against the tenant: the filter is only right if PostgREST reads it the way
  // the code means it, and a renamed column would answer 400, not an empty list.
  it('leaves out attachable entities in _core', async () => {
    const core = (await modules()).find((m) => m.module_name === CORE_MODULE_NAME)
    expect(core).toBeTruthy()

    const listed = (await entities(sidebarEntitiesQuery(core!.id, core!.module_name))).map(
      (e) => e.table_name,
    )
    const attachables = await entities(
      `module_id=eq.${core!.id}&is_attachable=is.true&select=table_name`,
    )
    // comments, files and tasks; the attachables panel tests rely on them too.
    expect(attachables.length).toBeGreaterThan(0)
    expect(listed.length).toBeGreaterThan(0)
    for (const { table_name } of attachables) expect(listed).not.toContain(table_name)
  })

  it('keeps attachable entities in modules other than _core', async () => {
    const other = (await modules()).find((m) => m.module_name !== CORE_MODULE_NAME)
    expect(other).toBeTruthy()

    const listed = (await entities(sidebarEntitiesQuery(other!.id, other!.module_name)))
      .map((e) => e.table_name)
      .sort()
    const nonChildren = (
      await entities(`module_id=eq.${other!.id}&is_child=not.is.true&select=table_name`)
    )
      .map((e) => e.table_name)
      .sort()
    expect(listed.length).toBeGreaterThan(0)
    expect(listed).toEqual(nonChildren)
  })
})

describe('sidebarSortKey', () => {
  it('ranks by entity_type when name_sort is empty', () => {
    expect(sidebarSortKey({ name_sort: '', entity_type: 'operational_workflow' }, 'Orders')).toBe('10Orders')
    expect(sidebarSortKey({ name_sort: '', entity_type: 'operational_record' }, 'Customers')).toBe('10Customers')
    expect(sidebarSortKey({ name_sort: '', entity_type: 'catalog' }, 'Products')).toBe('80Products')
    expect(sidebarSortKey({ name_sort: '', entity_type: 'junction' }, 'Links')).toBe('90Links')
    expect(sidebarSortKey({ name_sort: '', entity_type: 'unclassified' }, 'Misc')).toBe('90Misc')
    expect(sidebarSortKey({}, 'Misc')).toBe('90Misc')
  })

  it('uses name_sort in place of the rank when it is set', () => {
    expect(sidebarSortKey({ name_sort: '05', entity_type: 'catalog' }, 'Products')).toBe('05Products')
  })
})

describe('sortSidebarEntities', () => {
  it('lists operational entities, then catalogs, then the rest, by label within each', () => {
    const entities = [
      { table_name: 'regions', plural_label: 'Regions', name_sort: '', entity_type: 'catalog' },
      { table_name: 'misc', plural_label: 'Misc', name_sort: '', entity_type: 'unclassified' },
      { table_name: 'orders', plural_label: 'Orders', name_sort: '', entity_type: 'operational_workflow' },
      { table_name: 'customers', plural_label: 'Customers', name_sort: '', entity_type: 'operational_record' },
      { table_name: 'categories', plural_label: 'Categories', name_sort: '', entity_type: 'catalog' },
      { table_name: 'pinned', plural_label: 'Pinned', name_sort: '01', entity_type: 'catalog' },
    ]
    const sorted = sortSidebarEntities(entities, null, translate, 'en-US')
    expect(sorted.map((e) => e.label)).toEqual([
      'Pinned',
      'Customers',
      'Orders',
      'Categories',
      'Regions',
      'Misc',
    ])
  })
})
