/**
 * Custom keywords for sem-schema vocabulary
 */
import Ajv from 'ajv';
import { addPrecisionKeyword } from './precision';
import { addEnumKeyword } from './enum';
import { addJsonKeyword } from './json';
import { addJsonlogicKeyword } from './jsonlogic';
import { addKeyKeyword } from './key';

export { addPrecisionKeyword } from './precision';
export { addEnumKeyword, enumEntryValue } from './enum';
export { addJsonKeyword, JSON_KEYWORD } from './json';
export { addJsonlogicKeyword, JSONLOGIC_KEYWORD } from './jsonlogic';
export { addKeyKeyword, KEY_KEYWORD, KEY_FORMATS } from './key';

/**
 * Add all custom keywords to AJV instance
 */
export function addAllKeywords(ajv: Ajv): void {
  addPrecisionKeyword(ajv);
  addEnumKeyword(ajv);
  addJsonKeyword(ajv);
  addJsonlogicKeyword(ajv);
  addKeyKeyword(ajv);
}
