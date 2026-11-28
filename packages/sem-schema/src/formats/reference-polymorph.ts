import Ajv from 'ajv';

/**
 * <table>:<key>. The table name follows valid_table_name of the Semantius backend
 * (apps/_core/migrations/0130_dd_schema.once.sql): a lowercase letter or underscore, then
 * lowercase letters, digits or underscores. A table name has no colon, so the key is
 * everything after the first one: an integer, text, uuid or typeid key, which may itself
 * contain colons but no whitespace.
 */
const REFERENCE_POLYMORPH = /^([a-z_][a-z0-9_]*):\S+$/;

/**
 * Custom format validation for 'reference-polymorph' format
 * Validates the key of a record in one of several entities, written <table>:<key>
 * (users:42, tickets:tkt_01h2x)
 */
export function validateReferencePolymorphFormat(data: any): boolean {
  if (typeof data !== 'string') {
    return false;
  }
  const match = REFERENCE_POLYMORPH.exec(data);
  // Names ending in _ext are reserved in the backend for the table of an is_a or has_a
  // entity's own fields, so no entity has one
  return match !== null && !match[1].endsWith('_ext');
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
