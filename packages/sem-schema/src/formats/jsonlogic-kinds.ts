import Ajv from 'ajv';

/**
 * The JsonLogic formats that say what a value is for: a select rule, a filter definition,
 * validation rules, computed fields, an input type rule or a rollup definition. Plain
 * 'jsonlogic' is not one of them.
 *
 * The jsonlogic keyword (keywords/jsonlogic.ts), which preprocessSchema attaches to every
 * property with one of these formats, checks the rule kinds as it checks 'jsonlogic', for
 * now: a rule or an entry array, guessed from the value. The definition kinds
 * (JSONLOGIC_DEFINITION_FORMATS) are checked by validateJsonLogicDefinition, their rule under
 * `filter` as a 'jsonlogic' rule. Checks per kind are planned in
 * docs/jsonlogic-validation-plan.md. The formats are registered so the names are known to
 * AJV, and accept any string.
 */
export const JSONLOGIC_KIND_FORMATS = [
  'jsonlogic-select',
  'jsonlogic-filter',
  'jsonlogic-validation',
  'jsonlogic-computed',
  'jsonlogic-input-type',
  'jsonlogic-rollup'
];

/**
 * The kinds whose value is a definition object with its JsonLogic rule under `filter`, not a rule
 */
export const JSONLOGIC_DEFINITION_FORMATS = ['jsonlogic-filter', 'jsonlogic-rollup'];

/**
 * Add the JsonLogic kind formats to AJV instance
 */
export function addJsonlogicKindFormats(ajv: Ajv): void {
  for (const name of JSONLOGIC_KIND_FORMATS) {
    ajv.addFormat(name, {
      type: 'string',
      validate: (data: string) => typeof data === 'string'
    });
  }
}
