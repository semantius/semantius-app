import { useCallback } from 'react'
import { useRouter, useRouterState } from '@tanstack/react-router'
import { KeyRound } from 'lucide-react'
import { type EntityViewProps } from '@/types/metadata'
import { type RowMenuItem } from '@/components/data-table-view/DataTableView'
import { getConfig } from '@/lib/config'
import { useT } from '@/i18n'
import { EntityView } from '../EntityView'
import { AgentApiKeysPage } from './AgentApiKeysPage'

/** /admin/users is for creating agents, so Is Agent starts on. Module-scope so the form is not handed a new object each render. */
const CREATE_DEFAULTS = { is_agent: true }

/**
 * Specific override for the /admin/users grid. Identical to the generic EntityView,
 * except the add button reads "Add Agent", a create form starts with Is Agent on,
 * and each row's "..." menu gains a "Manage API keys" entry when the row is an
 * agent (`is_agent`). That entry opens the agent's API-keys page, which reuses
 * the settings card.
 */
export function Users(props: EntityViewProps) {
  const t = useT()
  const router = useRouter()
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const idColumn = props.metadata.table?.id_column || 'id'
  const viewName = `/${props.moduleId}/${props.table_name}`
  // A self-hosted stack has nothing that exchanges these keys; the settings
  // page hides the card for the same reason, so the menu item is hidden too.
  const showApiKeys = getConfig().backendType !== 'self_hosted'

  // Memoized: the grid rebuilds its columns — remounting every cell — whenever
  // this function's identity changes (see views/README.md).
  const getRowMenuItems = useCallback(
    (record: Record<string, unknown>): RowMenuItem[] =>
      record.is_agent && showApiKeys
        ? [
            {
              key: 'manage-api-keys',
              label: t('Manage API keys'),
              icon: KeyRound,
              onClick: () => {
                router.history.push(`${viewName}/${String(record[idColumn])}/api-keys`)
              },
            },
          ]
        : [],
    [t, router, viewName, idColumn, showApiKeys],
  )

  const apiKeysMatch = pathname.match(new RegExp(`^${viewName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/([^/]+)/api-keys$`))
  if (apiKeysMatch) {
    return <AgentApiKeysPage userId={apiKeysMatch[1]} metadata={props.metadata} />
  }

  return (
    <EntityView
      {...props}
      addLabel={t('Add Agent')}
      createDefaults={CREATE_DEFAULTS}
      getRowMenuItems={getRowMenuItems}
    />
  )
}
