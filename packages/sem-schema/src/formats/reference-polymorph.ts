import Ajv from 'ajv';

/**
 * Custom format validation for 'reference-polymorph' format.
 *
 * A value is `entity-name:id`. Empty string is valid so an optional field can
 * stay empty; required is a separate check.
 */
const POLYMORPH_PATTERN = /^[A-Za-z_][A-Za-z0-9_-]*:.+$/;

export function validateReferencePolymorphFormat(data: unknown): boolean {
  if (typeof data !== 'string') return false;
  if (data === '') return true;
  return POLYMORPH_PATTERN.test(data);
}

/**
 * Add 'reference-polymorph' format to AJV instance
 */
export function addReferencePolymorphFormat(ajv: Ajv): void {
  ajv.addFormat('reference-polymorph', {
    type: 'string',
    validate: validateReferencePolymorphFormat
  });
}
