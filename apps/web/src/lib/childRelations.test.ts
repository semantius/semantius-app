import { describe, expect, it } from 'vitest'
import type { ChildRelation } from '@/types/metadata'
import { childRelationsForForm } from './childRelations'

function child(id: string, plural_label_parent: string, plural_label = plural_label_parent): ChildRelation {
  return {
    id,
    title: plural_label,
    singular_label: plural_label,
    plural_label,
    plural_label_parent,
    id_column: 'id',
    label_column: 'id',
  }
}

describe('childRelationsForForm', () => {
  it('drops children whose table is the multi-reference junction, keeping the rest', () => {
    const shown = childRelationsForForm({
      children: [
        child('entity_attachables.attachable', 'Targets'),
        child('entity_attachables.target', 'Attachables'),
        child('fields.table_name', '', 'Fields'),
      ],
      properties: {
        attachables: {
          format: 'multi-reference',
          reference_table: 'entity_attachables:attachable',
          reference_table_name: 'entities:is_attachable',
        },
      },
    })
    expect(shown.map((entry) => entry.id)).toEqual(['fields.table_name'])
  })

  it('drops the permissions junction on roles and keeps users', () => {
    const shown = childRelationsForForm({
      children: [
        child('role_permissions.role_id', 'Permissions'),
        child('user_roles.role_id', 'Users'),
      ],
      properties: {
        permission_names: {
          format: 'multi-reference',
          reference_table: 'role_permissions:permission_name',
          reference_table_name: 'permissions',
        },
      },
    })
    expect(shown.map((entry) => entry.id)).toEqual(['user_roles.role_id'])
  })

  it('keeps every child when no multi-reference field names their table', () => {
    const children = [child('fields.table_name', '', 'Fields')]
    expect(childRelationsForForm({
      children,
      properties: { table_name: { format: 'text' } },
    })).toEqual(children)
  })
})
