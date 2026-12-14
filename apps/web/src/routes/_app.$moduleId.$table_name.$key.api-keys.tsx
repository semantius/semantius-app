import { createFileRoute } from '@tanstack/react-router'
import { translate } from '@/i18n'
import { pageTitle } from '@/lib/pageTitle'

export const Route = createFileRoute('/_app/$moduleId/$table_name/$key/api-keys')({
  head: () => ({ meta: [{ title: pageTitle(translate('API Keys')) }] }),
  component: () => null, // Content handled by parent route (Users.tsx)
})
