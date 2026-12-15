export { MarkdownEditor, prepareMarkdownFile, type MarkdownEditorProps } from './markdown-editor'
export { MarkdownView, type MarkdownViewProps } from './markdown-view'

import { MarkdownEditor, type MarkdownEditorProps } from './markdown-editor'

/** Default export for the lazy form-control chunk. */
export default function MarkdownField(props: MarkdownEditorProps) {
  return <MarkdownEditor {...props} />
}
