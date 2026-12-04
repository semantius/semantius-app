import Ajv from 'ajv';
import { isRecordKey } from '../formats/reference';
import { validateMultiReferenceFormat } from '../formats/multi-reference';
import { toFormatErrors } from './json';

/**
 * Internal keyword that validates values of the formats whose value is the key of another
 * record: `reference` and `parent` (one key) and `multi-reference` (an array of keys).
 *
 * Schema authors do not write it: preprocessSchema adds it next to the format, with the
 * format name as its value. A keyword is needed because AJV applies a format to one data type
 * only, and a key is an integer or a string; a multi-reference is an array, which never
 * reaches a format validator.
 *
 * Values of any other JSON type pass, because the type keyword reports them. Errors are
 * reported as `format` errors (params.format = the format name); see toFormatErrors.
 */
export const KEY_KEYWORD = 'x-sem-key';

/**
 * The formats checked by the key keyword
 */
export const KEY_FORMATS = ['reference', 'parent', 'multi-reference'];

export function addKeyKeyword(ajv: Ajv): void {
  ajv.addKeyword({
    keyword: KEY_KEYWORD,
    schemaType: 'string',
    compile(format: string) {
      const validateFn = function validate(data: unknown): boolean {
        if (format === 'multi-reference') {
          if (!Array.isArray(data)) return true;
          const issues = validateMultiReferenceFormat(data);
          if (issues.length === 0) return true;
          (validate as any).errors = toFormatErrors(format, issues);
          return false;
        }
        if ((typeof data !== 'number' && typeof data !== 'string') || isRecordKey(data)) return true;
        // The message AJV gives a format error, so it reads like the format check it replaces
        (validate as any).errors = toFormatErrors(format, [{ path: '', message: `must match format "${format}"` }]);
        return false;
      };
      return validateFn;
    },
    errors: true
  });
}
