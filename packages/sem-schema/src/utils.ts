import type { SchemaObject } from 'ajv';
import { JSON_KEYWORD, JSON_FORMATS } from './keywords/json';
import { JSONLOGIC_KEYWORD } from './keywords/jsonlogic';
import { KEY_KEYWORD, KEY_FORMATS } from './keywords/key';
import { JSONLOGIC_KIND_FORMATS } from './formats/jsonlogic-kinds';
import { enumEntryValue } from './keywords/enum';
import vocabularySchema from './vocabulary.json';

/**
 * The known formats and the JSON type each implies. Read from the one format list,
 * properties.format.oneOf in vocabulary.json; do not list formats anywhere else.
 */
const FORMAT_JSON_TYPES = new Map<string, string | string[]>(
  vocabularySchema.properties.format.oneOf.map((entry) => [entry.const, entry.jsonType])
);

/**
 * The formats named after the JSON type they imply (string, integer, object, ...)
 */
export const TYPE_NAME_FORMATS = [...FORMAT_JSON_TYPES].filter(([format, type]) => format === type).map(([format]) => format);

/**
 * The JSON types a schema may declare next to a format: the format's jsonType, with
 * integer and number interchangeable. A key format (reference, parent) allows integer and
 * string, because its type is the type of the referenced entity's key.
 */
function allowedTypes(format: string): string[] {
  const jsonType = FORMAT_JSON_TYPES.get(format) ?? [];
  const types = Array.isArray(jsonType) ? [...jsonType] : [jsonType];
  if (types.includes('integer') || types.includes('number')) {
    types.push(...['integer', 'number'].filter((t) => !types.includes(t)));
  }
  return types;
}

/**
 * Schema validation error
 */
export interface SchemaValidationError {
  schemaPath: string;
  message: string;
  keyword?: string;
  value?: any;
}

/**
 * Validate a schema and collect all errors
 * 
 * @param schema - The schema to validate
 * @param path - Current path in schema (for error messages)
 * @returns Array of validation errors (empty if valid)
 */
export function validateSchemaStructure(schema: SchemaObject, path: string = '#'): SchemaValidationError[] {
  const errors: SchemaValidationError[] = [];

  if (typeof schema !== 'object' || schema === null) {
    return errors;
  }

  // Validate format (AJV only warns about unknown formats, doesn't fail)
  if (schema.format && typeof schema.format === 'string') {
    if (!FORMAT_JSON_TYPES.has(schema.format)) {
      errors.push({
        schemaPath: path,
        message: `Unknown format "${schema.format}"`,
        keyword: 'format',
        value: schema.format
      });
    } else if (schema.type) {
      // The format implies the type (see preprocessSchema), so a declared type must be one
      // the format allows: {type: "string", format: "int32"} would let "x" through, because
      // a format only checks values of its own type
      const fmt = schema.format as string;
      const types = Array.isArray(schema.type) ? schema.type : [schema.type];
      const allowed = allowedTypes(fmt);
      if (!types.every((t: string) => allowed.includes(t))) {
        const expectedType = allowed.map((t) => `"${t}"`).join(' or ');
        const actualType = Array.isArray(schema.type) ? schema.type.join(', ') : schema.type;
        errors.push({
          schemaPath: path,
          message: `Format "${fmt}" is not compatible with type "${actualType}". Expected type ${expectedType}`,
          keyword: 'format',
          value: schema.format
        });
      }
    }

    // The items of a multi-reference are keys, so a declared item type must be one a
    // reference allows: {format: "multi-reference", items: {type: "boolean"}} could never hold a key
    if (schema.format === 'multi-reference' && schema.items && typeof schema.items === 'object' && schema.items.type) {
      const itemTypes = Array.isArray(schema.items.type) ? schema.items.type : [schema.items.type];
      const allowed = allowedTypes('reference');
      if (!itemTypes.every((t: string) => allowed.includes(t))) {
        const expectedType = allowed.map((t) => `"${t}"`).join(' or ');
        errors.push({
          schemaPath: `${path}/items`,
          message: `Format "multi-reference" is not compatible with items of type "${itemTypes.join(', ')}". Expected items of type ${expectedType}`,
          keyword: 'format',
          value: schema.items.type
        });
      }
    }
  }

  // Type validation is handled by vocabulary.json with draft-2020-12
  // Custom keyword validation (inputMode, precision, table, grid) is also handled by vocabulary.json

  // Validate properties keyword usage and recursively validate property schemas
  if (schema.properties && typeof schema.properties === 'object') {
    // If properties is present, type must be 'object' (or not specified, which is okay for partial schemas)
    if (schema.type) {
      const types = Array.isArray(schema.type) ? schema.type : [schema.type];
      // Check if 'object' is one of the types
      if (!types.includes('object')) {
        errors.push({
        schemaPath: path,
          message: `Schema has "properties" keyword but type is "${Array.isArray(schema.type) ? schema.type.join('|') : schema.type}". When "properties" is present, type must be "object" or not specified`,
          keyword: 'properties',
          value: schema.properties
        });
      }
    }

    // Recursively validate each property
    for (const [key, value] of Object.entries(schema.properties)) {
      if (typeof value === 'object' && value !== null) {
        errors.push(...validateSchemaStructure(value as SchemaObject, `${path}/properties/${key}`));
      }
    }
  }

  // Validate items
  if (schema.items && typeof schema.items === 'object') {
    errors.push(...validateSchemaStructure(schema.items as SchemaObject, `${path}/items`));
  }

  // Validate oneOf, anyOf, allOf
  const compositionKeywords = ['oneOf', 'anyOf', 'allOf'] as const;
  for (const keyword of compositionKeywords) {
    const value = schema[keyword];
    if (Array.isArray(value)) {
      value.forEach((subSchema, index) => {
        if (typeof subSchema === 'object' && subSchema !== null) {
          errors.push(...validateSchemaStructure(subSchema as SchemaObject, `${path}/${keyword}/${index}`));
        }
      });
    }
  }

  // Validate not
  if (schema.not && typeof schema.not === 'object') {
    errors.push(...validateSchemaStructure(schema.not as SchemaObject, `${path}/not`));
  }

  // Validate if/then/else
  if (schema.if && typeof schema.if === 'object') {
    errors.push(...validateSchemaStructure(schema.if as SchemaObject, `${path}/if`));
  }
  if (schema.then && typeof schema.then === 'object') {
    errors.push(...validateSchemaStructure(schema.then as SchemaObject, `${path}/then`));
  }
  if (schema.else && typeof schema.else === 'object') {
    errors.push(...validateSchemaStructure(schema.else as SchemaObject, `${path}/else`));
  }

  return errors;
}

/**
 * Preprocess schema to handle default type as string and enum empty string handling
 * 
 * When a schema has a format but no type, this function sets the type the format implies
 * (its jsonType in vocabulary.json, e.g. int32 -> integer, json -> every JSON type, html -> string)
 * This allows schemas like { format: "json" }, { format: "int32" } or { format: "object" } to work correctly
 * 
 * When a schema has an enum but inputMode is not "required", this function adds "" to the enum
 * This allows empty strings to be valid for optional enum fields
 *
 * When a schema has format "json", "file", "jsonlogic" or a JsonLogic kind format
 * ("jsonlogic-select", ..., "jsonlogic-filter", "jsonlogic-rollup"), this function attaches the matching
 * internal keyword, which validates the value whatever its JSON type (AJV only passes
 * strings to format validators; see keywords/json.ts and keywords/jsonlogic.ts). The same
 * goes for the key formats "reference", "parent" and "multi-reference" (keywords/key.ts):
 * a key is an integer or a string, and AJV applies a format to one of the two only
 */
export function preprocessSchema(schema: SchemaObject): SchemaObject {
  if (typeof schema !== 'object' || schema === null) {
    return schema;
  }

  const processed: SchemaObject = { ...schema };

  if (JSON_FORMATS.includes(processed.format as string)) {
    processed[JSON_KEYWORD] = processed.format;
  } else if (processed.format === 'jsonlogic' || JSONLOGIC_KIND_FORMATS.includes(processed.format as string)) {
    processed[JSONLOGIC_KEYWORD] = processed.format;
  } else if (KEY_FORMATS.includes(processed.format as string)) {
    processed[KEY_KEYWORD] = processed.format;
  }

  // If format is provided but type is not, use the type the format implies
  // (an unknown format falls back to string; validateSchemaStructure rejects it)
  if (processed.format && !processed.type) {
    const type = FORMAT_JSON_TYPES.get(processed.format as string) ?? 'string';
    processed.type = Array.isArray(type) ? [...type] : type;
  }

  // If enum is present and inputMode is not "required", add "" to enum if no entry has that value
  // This allows empty strings for optional enum fields. It goes last, as in the Semantius backend,
  // so the index in a schema error still points at the entry the author wrote
  if (processed.enum && Array.isArray(processed.enum) && (processed as any).inputMode !== 'required') {
    if (!processed.enum.some((entry) => enumEntryValue(entry) === '')) {
      processed.enum = [...processed.enum, ''];
    }
  }

  // Process properties recursively
  if (processed.properties && typeof processed.properties === 'object') {
    const newProperties: Record<string, SchemaObject> = {};
    for (const [key, value] of Object.entries(processed.properties)) {
      if (typeof value === 'object' && value !== null) {
        newProperties[key] = preprocessSchema(value as SchemaObject);
      } else {
        newProperties[key] = value as SchemaObject;
      }
    }
    processed.properties = newProperties;
  }

  // Process items if it's an array schema
  if (processed.items && typeof processed.items === 'object') {
    processed.items = preprocessSchema(processed.items as SchemaObject);
  }

  // Process oneOf, anyOf, allOf
  ['oneOf', 'anyOf', 'allOf'].forEach((keyword) => {
    if (Array.isArray(processed[keyword])) {
      processed[keyword] = (processed[keyword] as SchemaObject[]).map(s => preprocessSchema(s));
    }
  });

  return processed;
}
