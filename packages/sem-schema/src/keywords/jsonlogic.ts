import Ajv from 'ajv';
import { validateJsonLogic, validateJsonLogicDefinition } from '../jsonlogic/validate';
import { JSONLOGIC_DEFINITION_FORMATS } from '../formats/jsonlogic-kinds';
import { toFormatErrors } from './json';

/**
 * Internal keyword that validates values of `format: "jsonlogic"` and its kinds
 * (jsonlogic-select, jsonlogic-validation, ..., jsonlogic-filter, jsonlogic-rollup).
 *
 * Schema authors do not write it: preprocessSchema adds it next to the format, with the
 * format name as its value. A keyword is needed because AJV only passes strings to format
 * validators, and a JsonLogic rule is usually an object or array.
 *
 * The kinds are checked as jsonlogic is, for now: a rule or an entry array, guessed from the
 * value. jsonlogic-filter and jsonlogic-rollup are a definition object whose rule under `filter` is checked that
 * way. Checks per kind are planned in docs/jsonlogic-validation-plan.md.
 *
 * Errors are reported as `format` errors (params.format = the format name); see toFormatErrors.
 */
export const JSONLOGIC_KEYWORD = 'x-sem-jsonlogic';

export function addJsonlogicKeyword(ajv: Ajv): void {
  ajv.addKeyword({
    keyword: JSONLOGIC_KEYWORD,
    schemaType: 'string',
    compile(format: string) {
      const check = JSONLOGIC_DEFINITION_FORMATS.includes(format) ? validateJsonLogicDefinition : validateJsonLogic;
      const validateFn = function validate(data: unknown): boolean {
        const issues = check(data);
        if (issues.length === 0) return true;
        (validate as any).errors = toFormatErrors(format, issues);
        return false;
      };
      return validateFn;
    },
    errors: true
  });
}
