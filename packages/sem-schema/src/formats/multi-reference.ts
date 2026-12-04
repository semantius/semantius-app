import Ajv from 'ajv';
import type { JsonIssue } from '../json/validate';
import { isRecordKey } from './reference';

/**
 * Custom format validation for 'multi-reference' format
 * Validates the keys of records in another entity: an array whose items are all integers or
 * all strings (see isRecordKey), never both, and never the same key twice. An empty array is
 * valid; inputMode "required" rejects it (see validateData).
 *
 * Returns one issue per offending item, with the item's JSON pointer as its path.
 */
export function validateMultiReferenceFormat(data: unknown[]): JsonIssue[] {
  const issues: JsonIssue[] = [];
  const seen = new Set<unknown>();
  let keyType: 'integer' | 'string' | undefined;

  data.forEach((item, index) => {
    const path = `/${index}`;
    if (!isRecordKey(item)) {
      issues.push({ path, message: 'must be an integer or a non-empty string without whitespace' });
      return;
    }
    const itemType = typeof item === 'number' ? 'integer' : 'string';
    if (keyType === undefined) {
      keyType = itemType;
    } else if (itemType !== keyType) {
      issues.push({ path, message: `must be ${keyType === 'integer' ? 'an integer' : 'a string'} like the first key; integer and string keys must not be mixed` });
      return;
    }
    if (seen.has(item)) {
      issues.push({ path, message: `repeats the key ${JSON.stringify(item)}` });
      return;
    }
    seen.add(item);
  });

  return issues;
}

/**
 * Add 'multi-reference' format to AJV instance
 *
 * AJV only passes strings and numbers to a format validator, never an array, so the check
 * lives in the key keyword (keywords/key.ts), which preprocessSchema attaches to every
 * property with this format. The format is registered so the name is known to AJV.
 */
export function addMultiReferenceFormat(ajv: Ajv): void {
  ajv.addFormat('multi-reference', true);
}
