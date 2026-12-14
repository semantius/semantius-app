import { type EntityMetadata } from '@/types/metadata'
import { useTable } from '@/hooks/useTable'
import { getConfig } from '@/lib/config'
import { useT } from '@/i18n'
import { EntityBreadcrumb } from '@/components/EntityBreadcrumb'
import { ApiKeysCard } from '@/components/settings/ApiKeysCard'
import { ApiErrorDisplay } from '@/components/ApiErrorDisplay'
import { Loader2 } from 'lucide-react'

/**
 * The page "Manage API keys" on an agent row opens. The agent's display name
 * is the heading; the keys themselves are the same card the signed-in user
 * sees under Settings, pointed at this user id.
 */
export function AgentApiKeysPage({
  userId,
  metadata,
}: {
  userId: string
  metadata: EntityMetadata
}) {
  const t = useT()
  const tableName = metadata.table?.table_name || 'users'
  const idColumn = metadata.table?.id_column || 'id'
  const labelColumn = metadata.table?.label_column || 'display_name'
  const { data, isLoading, error } = useTable(tableName, {
    query: `select=${labelColumn}&${idColumn}=eq.${userId}`,
    enabled: !!userId,
  })
  const displayName = (data?.[0]?.[labelColumn] as string | undefined) || userId
  const numericUserId = Number(userId)
  const showApiKeys = getConfig().backendType !== 'self_hosted'
  const moduleId = metadata.table?.module_slug || 'admin'
  const entityPath = `/${moduleId}/${tableName}`

  return (
    <div className="space-y-6">
      <EntityBreadcrumb
        moduleId={moduleId}
        entityLabel={metadata.table?.plural_label || t('Records')}
        entityPath={entityPath}
        recordLabel={displayName}
      />
      <div>
        {isLoading ? (
          <div className="flex h-9 items-center">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <h1 className="text-3xl font-bold tracking-tight">{displayName}</h1>
        )}
        <p className="text-muted-foreground">{t('Manage API keys for programmatic access')}</p>
      </div>
      {error ? (
        <ApiErrorDisplay error={error} title={t('Error loading record')} />
      ) : showApiKeys && Number.isFinite(numericUserId) ? (
        <ApiKeysCard userId={numericUserId} />
      ) : null}
    </div>
  )
}
