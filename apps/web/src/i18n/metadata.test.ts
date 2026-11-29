import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { EntityMetadata } from '@/types/metadata'
import {
  activateLocale,
  localeLayers,
  resolveRenderedText,
  setRecordingRenders,
  type LocaleFile,
  type LocaleLayer,
} from '.'
import { enumEntries, enumEntry, enumLabel, localizeMetadata, metadataText, normalizeEnumEntry } from './metadata'

/**
 * Model text, rendered as messages.
 *
 * These labels come from `get_schema`, so the only thing that can go wrong is
 * the KEY: a mismatch between what the file spells and what the app looks up
 * shows as "the translation silently did nothing". Every test here therefore
 * goes through a real activation — a test language supplied as a layer of the
 * real store — rather than a hand-built lookup.
 */

const TEST_LANGUAGE = 'xx-TEST'

const file: LocaleFile = {
  locale: TEST_LANGUAGE,
  messages: {
    'module.crm.customers.entity.singular_label': 'Kunde',
    'module.crm.customers.entity.plural_label': 'Kunden',
    'module.crm.customers.entity.description': 'Alle Kunden',
    'module.crm.customers.field.status.title': 'Status',
    'module.crm.customers.enum.status.active': 'Aktiv',
    'module.crm.customers.enum.status.inactive': 'Inaktiv',
    'module.crm.customers.enum.raci.responsible': 'Verantwortlich (R)',
    'module.crm.customers.field.company_name.title': 'Firma',
    'module.crm.customers.field.company_name.description': 'Der eingetragene Name',
    'module.crm.orders.entity.plural_label': 'Aufträge',
    'module.crm.orders.field.customer_id.title': 'Kunde',
    'module.crm.orders.field.customer_id.plural_label_parent': 'Aufträge des Kunden',
    'module.crm.name': 'Kundenpflege',
    // Generic field entries, and one entity overriding one of them.
    'module.*.*.field.created_by.title': 'Erstellt von',
    'module.*.*.field.created_by.description': 'Wer den Datensatz angelegt hat',
    'module.*.*.field.updated_by.title': '',
    'module.crm.orders.field.created_by.title': 'Aufgegeben von',
  },
}

const layer: LocaleLayer = {
  name: 'test',
  load: (language) => Promise.resolve(language === TEST_LANGUAGE ? file : null),
}

beforeEach(async () => {
  localeLayers.push(layer)
  await activateLocale({ language: TEST_LANGUAGE, locale: TEST_LANGUAGE })
})

afterEach(async () => {
  localeLayers.splice(localeLayers.indexOf(layer), 1)
  await activateLocale({ language: 'en-US', locale: 'en-US' })
})

function metadata(): EntityMetadata {
  return {
    table: {
      table_name: 'customers',
      module_slug: 'crm',
      singular: 'customer',
      plural: 'customers',
      singular_label: 'Customer',
      plural_label: 'Customers',
      description: 'All customers',
      id_column: 'id',
      label_column: 'company_name',
    },
    properties: {
      company_name: { type: 'string', title: 'Company Name', description: 'The registered name' },
      status: { type: 'string', title: 'Status', enum: ['active', 'inactive', 'archived'] },
      untouched: { type: 'string', title: 'Untouched' },
    },
    children: [
      {
        id: 'orders.customer_id',
        title: 'Customer',
        singular_label: 'Order',
        plural_label: 'Orders',
        plural_label_parent: 'Orders of the customer',
        id_column: 'id',
        label_column: 'order_id',
      },
    ],
  }
}

describe('localizeMetadata', () => {
  it('replaces the entity, field and enum labels it has', () => {
    const localized = localizeMetadata(metadata())

    expect(localized.table?.singular_label).toBe('Kunde')
    expect(localized.table?.plural_label).toBe('Kunden')
    expect(localized.table?.description).toBe('Alle Kunden')
    expect(localized.properties?.company_name.title).toBe('Firma')
    expect(localized.properties?.company_name.description).toBe('Der eingetragene Name')
    expect(localized.properties?.status.enum_labels).toEqual({ active: 'Aktiv', inactive: 'Inaktiv' })
  })

  it('leaves the stored enum VALUES alone — they are what the database holds', () => {
    expect(localizeMetadata(metadata()).properties?.status.enum).toEqual(['active', 'inactive', 'archived'])
  })

  it('leaves a label with no translation exactly as the model spelled it', () => {
    const localized = localizeMetadata(metadata())

    expect(localized.properties?.untouched.title).toBe('Untouched')
    // 'archived' has no entry, so nothing claims to translate it.
    expect(localized.properties?.status.enum_labels?.archived).toBeUndefined()
  })

  it('keys a value/label enum by the stored value and shows the schema label when nothing is translated', () => {
    const meta = metadata()
    const enumPairs = [
      { value: 'responsible', label: 'Responsible (R)' },
      { value: 'accountable', label: 'Accountable (A)' },
      { value: 'consulted', label: 'Consulted (C)' },
      { value: 'informed', label: 'Informed (I)' },
      '',
    ]
    meta.properties!.raci = { type: 'string', title: 'RACI', enum: enumPairs }

    const localized = localizeMetadata(meta)
    const raci = localized.properties?.raci

    // The walk must not rewrite the array `get_schema` sent — stored values
    // stay in `enum`, labels live in `enum_labels`.
    expect(raci?.enum).toEqual(enumPairs)
    expect(raci?.enum_labels).toEqual({
      responsible: 'Verantwortlich (R)',
      accountable: 'Accountable (A)',
      consulted: 'Consulted (C)',
      informed: 'Informed (I)',
    })
    expect(enumLabel(raci, 'responsible')).toBe('Verantwortlich (R)')
    expect(enumLabel(raci, 'accountable')).toBe('Accountable (A)')
    expect(enumLabel(raci, '')).toBe('')
  })

  it('shows a schema label for an empty stored value without minting a key', () => {
    const meta = metadata()
    meta.properties!.status.enum = [{ value: '', label: 'Unset' }, 'active']

    expect(() => localizeMetadata(meta)).not.toThrow()
    const localized = localizeMetadata(meta)
    expect(localized.properties?.status.enum_labels).toEqual({
      '': 'Unset',
      active: 'Aktiv',
    })
    expect(enumLabel(localized.properties?.status, '')).toBe('Unset')
  })

  it('survives unexpected types in enum instead of calling string methods on them', () => {
    const meta = metadata()
    meta.properties!.status.enum = [
      'active',
      { value: 'inactive', label: 'Inactive' },
      { not: 'an entry' } as never,
      3 as never,
      null as never,
      { value: 'archived' },
    ]

    expect(() => localizeMetadata(meta)).not.toThrow()
    const localized = localizeMetadata(meta)
    expect(localized.properties?.status.enum_labels).toEqual({
      active: 'Aktiv',
      inactive: 'Inaktiv',
    })
    expect(enumLabel(localized.properties?.status, 'archived')).toBe('archived')
  })

  it('survives an enum whose stored value is empty — the model has several', () => {
    // `entities.edit_mode` and `modules.module_type` both carry '' as their
    // "unset" option, and an enum value IS the key's last segment. There is no
    // key to record, clear or translate for one, so the walk has to pass over
    // it rather than mint an id that cannot exist.
    const meta = metadata()
    meta.properties!.status.enum = ['', 'active', 'inactive']

    const localized = localizeMetadata(meta)

    expect(localized.properties?.status.enum).toEqual(['', 'active', 'inactive'])
    expect(localized.properties?.status.enum_labels).toEqual({ active: 'Aktiv', inactive: 'Inaktiv' })
  })

  it('survives a module with no slug, for the same reason', () => {
    expect(() => metadataText(['module', '', 'description'] as never, '')).not.toThrow()
  })

  it('does not mutate the loader data it was handed', () => {
    const original = metadata()
    localizeMetadata(original)

    expect(original.table?.plural_label).toBe('Customers')
    expect(original.properties?.status.enum_labels).toBeUndefined()
  })

  it('answers the SAME object when nothing applies, so a memo below can trust identity', () => {
    const other = { ...metadata(), table: { ...metadata().table!, module_slug: 'elsewhere' } }
    expect(localizeMetadata(other)).toBe(other)
  })

  it('keys a child relation by the child table and the foreign-key field, under the parent module', () => {
    const localized = localizeMetadata(metadata())

    expect(localized.children?.[0].plural_label).toBe('Aufträge')
    expect(localized.children?.[0].title).toBe('Kunde')
    expect(localized.children?.[0].plural_label_parent).toBe('Aufträge des Kunden')
    // No translation for the singular, so the model's word stands.
    expect(localized.children?.[0].singular_label).toBe('Order')
  })

  it('is a no-op for metadata with no module slug or table name to key on', () => {
    const bare: EntityMetadata = { properties: { a: { type: 'string' } } }
    expect(localizeMetadata(bare)).toBe(bare)
  })
})

describe('a field every entity has', () => {
  /** An entity carrying the audit fields, in `slug`. */
  function audited(slug: string, table: string): EntityMetadata {
    return {
      table: { ...metadata().table!, module_slug: slug, table_name: table },
      properties: {
        created_by: {
          type: 'string',
          title: 'Created By',
          description: 'The user who created the record (set by the database)',
        },
        updated_by: { type: 'string', title: 'Updated By' },
        fax: { type: 'string', title: 'Fax' },
      },
    }
  }

  afterEach(() => setRecordingRenders(false))

  it('is translated once, by the generic module.*.*.field entry', () => {
    const props = localizeMetadata(audited('crm', 'customers')).properties

    expect(props?.created_by.title).toBe('Erstellt von')
    expect(props?.created_by.description).toBe('Wer den Datensatz angelegt hat')
  })

  it('covers a module the language file has never heard of', () => {
    // A tenant's own module is never recorded into the shipped files, so a
    // per-entity key could not exist for it; the generic one still applies.
    expect(localizeMetadata(audited('equipment', 'machines')).properties?.created_by.title).toBe('Erstellt von')
  })

  it('lets one entity say something else under its own key, the rest still generic', () => {
    const props = localizeMetadata(audited('crm', 'orders')).properties

    expect(props?.created_by.title).toBe('Aufgegeben von')
    expect(props?.created_by.description).toBe('Wer den Datensatz angelegt hat')
  })

  it('falls back to the model English when neither key is translated', () => {
    const props = localizeMetadata(audited('crm', 'customers')).properties

    expect(props?.updated_by.title).toBe('Updated By')
    // A field-specific key stays per entity: nothing generic for fax.
    expect(props?.fax.title).toBe('Fax')
  })

  it('records, for translate mode, the key a translator should edit', () => {
    setRecordingRenders(true)
    localizeMetadata(audited('crm', 'customers'))
    localizeMetadata(audited('crm', 'orders'))

    // Translated generically: the generic key, so the edit lands on every entity.
    expect([...(resolveRenderedText('Erstellt von') ?? [])]).toEqual(['module.*.*.field.created_by.title'])
    // The entity's own translation: its own key.
    expect([...(resolveRenderedText('Aufgegeben von') ?? [])]).toEqual(['module.crm.orders.field.created_by.title'])
    // Not yet translated, but the language file has the generic entry: that one
    // is the work, not one empty key per entity.
    expect([...(resolveRenderedText('Updated By') ?? [])]).toEqual(['module.*.*.field.updated_by.title'])
    // No generic entry anywhere: per entity, as before.
    expect([...(resolveRenderedText('Fax') ?? [])]).toEqual([
      'module.crm.customers.field.fax.title',
      'module.crm.orders.field.fax.title',
    ])
  })
})

describe('enumLabel', () => {
  it('falls back to the stored value, which is what the grid showed before', () => {
    const status = localizeMetadata(metadata()).properties?.status

    expect(enumLabel(status, 'active')).toBe('Aktiv')
    expect(enumLabel(status, 'archived')).toBe('archived')
    expect(enumLabel(undefined, 'active')).toBe('active')
  })

  it('falls back to the schema label when no translation is filled', () => {
    const property = {
      type: 'string',
      enum: [{ value: 'responsible', label: 'Responsible (R)' }, ''],
    }
    expect(enumLabel(property, 'responsible')).toBe('Responsible (R)')
    expect(enumLabel(property, '')).toBe('')
  })
})

describe('normalizeEnumEntry', () => {
  it('treats a plain string as both value and label', () => {
    expect(normalizeEnumEntry('responsible')).toEqual({ value: 'responsible', label: 'responsible' })
    expect(normalizeEnumEntry('')).toEqual({ value: '', label: '' })
  })

  it('reads value/label pairs and defaults a missing label to the value', () => {
    expect(normalizeEnumEntry({ value: 'responsible', label: 'Responsible (R)' })).toEqual({
      value: 'responsible',
      label: 'Responsible (R)',
    })
    expect(normalizeEnumEntry({ value: 'open' })).toEqual({ value: 'open', label: 'open' })
  })

  it('keeps optional description, color and icon, and reads iconName as icon', () => {
    expect(
      normalizeEnumEntry({
        value: 'picking',
        label: 'Picking',
        description: 'Warehouse is assembling the order',
        color: '#FDBA74',
        icon: 'forklift',
      }),
    ).toEqual({
      value: 'picking',
      label: 'Picking',
      description: 'Warehouse is assembling the order',
      color: '#FDBA74',
      icon: 'forklift',
    })
    expect(
      normalizeEnumEntry({ value: 'shipped', label: 'Shipped', iconName: 'truck' }),
    ).toEqual({ value: 'shipped', label: 'Shipped', icon: 'truck' })
    expect(normalizeEnumEntry({ value: 'pending', label: 'Pending', icon: '  ' })).toEqual({
      value: 'pending',
      label: 'Pending',
    })
  })

  it('looks up the normalized entry by stored value', () => {
    const property = {
      type: 'string',
      enum: [
        { value: 'picking', label: 'Picking', icon: 'forklift', color: '#FDBA74' },
        'pending',
      ],
    }
    expect(enumEntry(property, 'picking')).toEqual({
      value: 'picking',
      label: 'Picking',
      icon: 'forklift',
      color: '#FDBA74',
    })
    expect(enumEntry(property, 'pending')).toEqual({ value: 'pending', label: 'pending' })
    expect(enumEntry(property, 'missing')).toBeUndefined()
  })

  it('drops anything that is not a string or a { value } object', () => {
    expect(normalizeEnumEntry(null)).toBeUndefined()
    expect(normalizeEnumEntry(3)).toBeUndefined()
    expect(normalizeEnumEntry({ label: 'No value' })).toBeUndefined()
    expect(normalizeEnumEntry({ value: 1 })).toBeUndefined()
    expect(enumEntries(['a', { value: 'b', label: 'B' }, { nope: true }, 2])).toEqual([
      { value: 'a', label: 'a' },
      { value: 'b', label: 'B' },
    ])
  })
})

describe('metadataText', () => {
  it('drops the braces out of model text, keeping what they contained', () => {
    // The real description of `entities.catalog_entity_aliases`: braces that
    // are a JSON example, not an argument. Model text never receives values, so
    // a brace in it cannot be a placeholder — and left in it is valid ICU
    // naming the format type `source_domain`, which has no formatter. This once
    // asserted the description came back UNCHANGED, which kept the screen up
    // but let the braces travel into the discovered source and out again as
    // something the importer demanded of every translation.
    const description = 'JSON array of {alias_code, source_domain, source_module, decided}. Append-only.'
    expect(metadataText(['module', 'admin', 'entities', 'field', 'catalog_entity_aliases', 'description'], description)).toBe(
      'JSON array of alias_code, source_domain, source_module, decided. Append-only.',
    )
  })

  it('answers the translation, else the fallback the model supplied, else nothing', () => {
    expect(metadataText(['module', 'crm', 'name'], 'CRM')).toBe('Kundenpflege')
    expect(metadataText(['module', 'crm', 'description'], 'Contacts')).toBe('Contacts')
    // An empty fallback is not a message: nothing is looked up and nothing minted.
    expect(metadataText(['module', 'crm', 'description'], undefined)).toBeUndefined()
    expect(metadataText(['module', 'crm', 'description'], '')).toBe('')
  })
})
