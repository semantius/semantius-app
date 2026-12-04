import Ajv from 'ajv';

/**
 * The key of a record: an integer, or a non-empty string without whitespace (a text, uuid or
 * typeid key). The type of a referenced entity's key decides which one a field holds; the
 * schema says so with its type, and without one both are accepted. The string rule is the
 * same as for the key part of reference-polymorph.
 */
export function isRecordKey(data: unknown): boolean {
  if (typeof data === 'number') {
    return Number.isInteger(data);
  }
  return typeof data === 'string' && /^\S+$/.test(data);
}

/**
 * Custom format validation for 'reference' format
 * Validates the key of a record in another entity: an integer or a string (see isRecordKey)
 */
export function validateReferenceFormat(data: unknown): boolean {
  return isRecordKey(data);
}

/**
 * Add 'reference' format to AJV instance
 *
 * AJV applies a format to one data type only, strings or numbers, and a key is either. The
 * check therefore lives in the key keyword (keywords/key.ts), which preprocessSchema attaches
 * to every property with this format. The format is registered so the name is known to AJV.
 */
export function addReferenceFormat(ajv: Ajv): void {
  ajv.addFormat('reference', true);
}
