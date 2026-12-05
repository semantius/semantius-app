/**
 * One `enum` entry from `get_schema`. A string is the stored value (and the
 * label). An object names them separately; `label` is optional and equals
 * `value` when omitted.
 */
export type JsonSchemaEnumEntry =
  | string
  | {
      value: string
      label?: string
      description?: string
      color?: string
      /** Lucide icon name. `get_schema` spells this `icon`; some payloads use `iconName`. */
      icon?: string
      iconName?: string
    }

// JSON Schema property definition
export interface JsonSchemaProperty {
  type: string | string[]
  required?: boolean
  title?: string
  description?: string
  format?: string
  /**
   * Allowed stored values. `get_schema` sends each entry as a string or as
   * `{ value, label }`. A plain string is its own label. The stored `value` is
   * what the database holds and what filters compare; read display text
   * through `enumLabel(property, value)`, never by using an entry as a string.
   */
  enum?: JsonSchemaEnumEntry[]
  // Display labels for the enum values above, keyed by the STORED value. The one
  // consumer-facing slot for translated model labels: `localizeMetadata` fills
  // it from the active language's overrides at render time (src/i18n/labels.ts),
  // and a future server-side label channel would fill the same slot with no call
  // site changing. Read it through `enumLabel(property, value)`, which falls back
  // to the schema label, then the raw value — the enum's own `value` strings are
  // what the database holds and what filters and comparisons keep using.
  enum_labels?: Record<string, string>
  default?: unknown
  minimum?: number
  maximum?: number
  // Sem-schema number precision: fixed decimal places (0–4). Drives locale number
  // formatting in the grid and the number form control (see lib/number-format.ts).
  precision?: number
  pattern?: string
  items?: JsonSchemaProperty
  additionalProperties?: boolean | JsonSchemaProperty
  // Column classification (Sem Schema extension). Notable values:
  // 'fk_label'  — synthetic companion of a reference field, holds the composed
  //               label of the referenced row (e.g. supplier_id_label).
  // '_label'    — the row's own composed, human-readable label.
  //               Those two are display-source fields, NOT standalone grid columns.
  // 'rollup' / 'computed' / 'computed_label' — derived values. SchemaForm
  //               never submits or requires them, whatever their inputMode;
  //               omitted, 'default' or 'required' is drawn as 'disabled'.
  ctype?: string
  /**
   * Aggregation for `ctype: 'rollup'`. `link_field` is `"<table>.<column>"`
   * pointing at the child FK; the form's drill-down link opens that table
   * filtered to this row's id.
   */
  rollup?: {
    function?: string
    link_field?: string
    include_hidden_rows?: boolean
    value_field?: string
  }
  // Whether the column accepts writes. `false` marks computed/synthetic
  // projections (e.g. ctype 'fk_label'/'_label') that are NOT real DB columns —
  // they must be excluded from INSERT/UPDATE payloads or PostgREST returns PGRST204.
  writable?: boolean
  // Whether the column can appear in a PostgREST select (computed columns are
  // selectable even though they are not writable).
  selectable?: boolean
  // Foreign key reference fields (Sem Schema extension)
  reference_table?: string
  /**
   * Target table of a `multi-reference` field, optionally with a search
   * filter (`entities:is_attachable`). `reference_table` on that format is
   * the junction, not the picker target.
   */
  reference_table_name?: string
  reference_table_id_column?: string
  reference_table_label_column?: string
  reference_table_plural_label?: string
  reference_table_singular_label?: string
  reference_delete_mode?: string
  // Display width hint
  width?: 's' | 'm' | 'w' | 'default' | string
}

// Sem Schema table metadata
export interface SemSchemaTable {
  table_name: string
  singular: string
  plural: string
  singular_label: string
  plural_label: string
  icon_name?: string
  description?: string
  module_id?: number
  // The module's slug, as `get_schema` returns it beside `module_id`. It is
  // what every metadata message key starts with (`module.<slug>.<table>…`,
  // see src/i18n/catalog.ts) — never the route param, which is a catch-all
  // and wrong for a parent-filtered view that fetches ANOTHER entity's schema.
  module_slug: string
  view_permission?: string | null
  edit_permission?: string | null
  id_column: string
  label_column: string
  managed?: boolean
  searchable?: boolean
  is_child?: boolean
  edit_mode?: 'auto' | 'modal' | 'sidebar' | 'page'
  // Name of the integer column that stores explicit row ordering (values
  // increment by 10). When present and non-empty, the grid enables drag-and-drop
  // row reordering. May be absent from `properties`, but is always appended to
  // the select/order of list queries so the rows come back in saved order.
  order_column?: string
  // JsonLogic derivations the backend evaluates on every write. The form also
  // evaluates them when an input changes so disabled computed fields update live.
  computed_fields?: Array<{ name: string; jsonlogic: unknown; description?: string }>
  created_at?: string
  updated_at?: string
}

export type { SemSchemaTable as TableMetadata }

// Child relation metadata (from get_schema children array)
export interface ChildRelation {
  id: string
  title: string
  singular_label: string
  plural_label: string
  singular_label_parent?: string
  plural_label_parent?: string
  id_column: string
  label_column: string
}

/** An attachable entity listed on a target's `get_schema` `attachables` array. */
export interface Attachable {
  entity_name: string
  singular_label: string
  plural_label: string
  icon_name?: string
  view_permission?: string
  edit_permission?: string
}

// Entity metadata with JSON Schema support
export interface EntityMetadata {
  $schema?: string
  $id?: string
  $vocabulary?: Record<string, boolean>
  title?: string
  description?: string
  type?: string
  additionalProperties?: boolean
  properties?: Record<string, JsonSchemaProperty>
  required?: string[]
  table?: SemSchemaTable
  children?: ChildRelation[]
  attachables?: Attachable[]

  // Legacy fields for backward compatibility
  table_name?: string
  label?: string
  fields?: Array<{
    name: string
    type: string
    required: boolean
  }>
}

export interface EntityViewProps {
  moduleId: string
  table_name: string
  recordId: string
  metadata: EntityMetadata
}
