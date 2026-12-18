import { useState } from 'react'
import { AttachableEntity } from './AttachableEntity'
import { canonicalRecordRef, recordRef } from './attachables'
import { ApiErrorDisplay } from '@/components/ApiErrorDisplay'
import { NamedIcon } from '@/components/ui-ext/named-icon'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui-ext/tabs'
import { useRpc } from '@/hooks/useRpc'
import { useT } from '@/i18n'
import type { Attachable } from '@/types/metadata'

/**
 * Tabs for the attachable entities listed on a target's schema. Each trigger
 * uses the plural label, with `icon_name` to its left when the schema sent one.
 * Only the active tab mounts `AttachableEntity`, so a switch shows a skeleton
 * until that entity's records load.
 */
export function AttachablesPanel({
  attachables,
  parentEntityName,
  parentRecordId,
}: {
  attachables: Attachable[]
  parentEntityName?: string
  parentRecordId?: string | null
}) {
  const t = useT()
  const first = attachables[0]
  const [active, setActive] = useState(first?.entity_name ?? '')

  const rawRef =
    parentEntityName && parentRecordId != null && parentRecordId !== ''
      ? recordRef(parentEntityName, parentRecordId)
      : null
  const canonicalQuery = useRpc<unknown>('record_ref_canonical', {
    params: { p_ref: rawRef ?? '' },
    enabled: !!rawRef,
  })

  if (!first) return null

  const activeAttachable = attachables.find((item) => item.entity_name === active) ?? first

  let parentRef: string | null | undefined
  if (!rawRef) {
    parentRef = null
  } else if (canonicalQuery.isLoading) {
    parentRef = undefined
  } else if (canonicalQuery.error) {
    parentRef = undefined
  } else {
    parentRef = canonicalRecordRef(canonicalQuery.data)
  }

  return (
    <Tabs
      value={active || first.entity_name}
      onValueChange={(value) => {
        if (typeof value === 'string' && value) setActive(value)
      }}
      className="flex w-full flex-col"
    >
      <TabsList variant="line" className="shrink-0">
        {attachables.map((attachable) => (
          <TabsTrigger key={attachable.entity_name} value={attachable.entity_name}>
            {attachable.icon_name ? (
              <NamedIcon name={attachable.icon_name} data-icon="inline-start" aria-hidden="true" />
            ) : null}
            {attachable.plural_label}
          </TabsTrigger>
        ))}
      </TabsList>
      {attachables.map((attachable) => (
        <TabsContent
          key={attachable.entity_name}
          value={attachable.entity_name}
          className="flex-1"
        >
          {attachable.entity_name === activeAttachable.entity_name ? (
            canonicalQuery.error ? (
              <ApiErrorDisplay error={canonicalQuery.error} title={t('Error loading record')} />
            ) : (
              <AttachableEntity
                attachable={attachable}
                parentRef={parentRef}
                hostAttachables={attachables}
              />
            )
          ) : null}
        </TabsContent>
      ))}
    </Tabs>
  )
}
