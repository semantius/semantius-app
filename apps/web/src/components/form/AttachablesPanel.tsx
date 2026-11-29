import { AttachableEntity } from './AttachableEntity'
import { NamedIcon } from '@/components/ui-ext/named-icon'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui-ext/tabs'
import type { Attachable } from '@/types/metadata'

/**
 * Tabs for the attachable entities listed on a target's schema. Each trigger
 * uses the plural label, with `icon_name` to its left when the schema sent one.
 * The active tab mounts `AttachableEntity` with that entry as its prop.
 */
export function AttachablesPanel({ attachables }: { attachables: Attachable[] }) {
  const first = attachables[0]
  if (!first) return null

  return (
    <Tabs defaultValue={first.entity_name} className="w-full">
      <TabsList variant="line">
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
        <TabsContent key={attachable.entity_name} value={attachable.entity_name}>
          <AttachableEntity attachable={attachable} />
        </TabsContent>
      ))}
    </Tabs>
  )
}
