import Ajv from 'ajv';

/**
 * Custom format validation for 'file' format
 *
 * The metadata of a file, stored as JSON: validates exactly like 'json'. A value is JSON
 * text or an already-parsed JSON value, but AJV only hands strings to a format validator,
 * so the real check lives in the json keyword (keywords/json.ts), which preprocessSchema
 * attaches to every property with this format. The format itself is registered so the
 * name is known to AJV, and accepts any string.
 */
export function validateFileFormat(data: string): boolean {
  return typeof data === 'string';
}

/**
 * Add 'file' format to AJV instance
 */
export function addFileFormat(ajv: Ajv): void {
  ajv.addFormat('file', {
    type: 'string',
    validate: validateFileFormat
  });
}
