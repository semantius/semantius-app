import { createFileRoute } from '@tanstack/react-router'
import { translate } from '@/i18n'
import { pageTitle } from '@/lib/pageTitle'

export const Route = createFileRoute('/_app/$moduleId/$table_name/$key/edit')({
  head: ({ params }) => ({
    meta: [{ title: pageTitle(translate('{table} {key} · Edit', { table: params.table_name, key: params.key })) }],
  }),
  component: () => null, // Content handled by parent route (EntityView.tsx)
})
