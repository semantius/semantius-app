import Ajv from 'ajv';

/**
 * Custom format validation for 'markdown' format
 * Markdown text (rendered as a Markdown editor in UIs). Every string is valid Markdown,
 * so only the type is checked
 */
export function validateMarkdownFormat(data: string): boolean {
  return typeof data === 'string';
}

/**
 * Add 'markdown' format to AJV instance
 */
export function addMarkdownFormat(ajv: Ajv): void {
  ajv.addFormat('markdown', {
    type: 'string',
    validate: validateMarkdownFormat
  });
}
