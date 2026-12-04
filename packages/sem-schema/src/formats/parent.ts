import Ajv from 'ajv';
import { isRecordKey } from './reference';

/**
 * Custom format validation for 'parent' format
 * Validates the key of the record that owns this one: an integer or a string (see isRecordKey)
 */
export function validateParentFormat(data: unknown): boolean {
  return isRecordKey(data);
}

/**
 * Add 'parent' format to AJV instance
 *
 * As for reference, the check lives in the key keyword (keywords/key.ts); the format is
 * registered so the name is known to AJV.
 */
export function addParentFormat(ajv: Ajv): void {
  ajv.addFormat('parent', true);
}
