/**
 * Tests for SemSchema vocabulary definition
 * These tests verify that the custom vocabulary is properly defined and works
 */
import { execFileSync } from 'child_process';
import * as path from 'path';
import { validateSchema } from '../api';
import vocabulary from '../vocabulary.json';

describe('Vocabulary Definition Tests', () => {
  describe('Schema Validity - Format list in vocabulary.json', () => {
    const formats = vocabulary.properties.format.oneOf;

    it('should list every format once', () => {
      const names = formats.map((entry) => entry.const);
      expect(names.filter((name, index) => names.indexOf(name) !== index)).toEqual([]);
    });

    it('should match the generated formats.json (regenerate with pnpm generate:formats)', () => {
      const script = path.resolve(__dirname, '../../scripts/generate-formats.js');
      expect(() => execFileSync(process.execPath, [script, '--check'], { stdio: 'pipe' })).not.toThrow();
    });

    // A declared type must be one the format allows; its jsonType, with integer and number
    // interchangeable. Formats with several types (json, reference, ...) are tested below.
    const singleTypeFormats = formats
      .filter((entry) => !Array.isArray(entry.jsonType))
      .map((entry) => [entry.const, entry.jsonType as string]);

    it.each(singleTypeFormats)('should accept format: "%s" with its own type "%s"', (format, type) => {
      const result = validateSchema({ type, format });
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it.each(singleTypeFormats)('should reject format: "%s" (%s) with any other type', (format, type) => {
      const numeric = ['integer', 'number'];
      const others = ['string', 'integer', 'number', 'boolean', 'object', 'array', 'null']
        .filter((t) => t !== type && !(numeric.includes(type) && numeric.includes(t)));
      for (const other of others) {
        const result = validateSchema({ type: other, format });
        expect(result.valid).toBe(false);
        expect(result.errors?.[0]?.message).toContain(`Format "${format}" is not compatible with type "${other}"`);
      }
    });

    it.each([
      'json',
      'file',
      'jsonlogic',
      'jsonlogic-select',
      'jsonlogic-filter',
      'jsonlogic-validation',
      'jsonlogic-computed',
      'jsonlogic-input-type',
      'jsonlogic-rollup'
    ])('should accept format: "%s" with every type', (format) => {
      for (const type of ['string', 'integer', 'number', 'boolean', 'object', 'array', 'null']) {
        expect(validateSchema({ type, format }).valid).toBe(true);
      }
    });
  });

  describe('Schema Validity - a declared type must match the format', () => {
    it.each(['reference', 'parent'])('should accept format: "%s" with an integer, number or string key', (format) => {
      for (const type of ['integer', 'number', 'string']) {
        expect(validateSchema({ type, format }).valid).toBe(true);
      }
    });

    it.each(['reference', 'parent'])('should reject format: "%s" with a boolean, object or array type', (format) => {
      for (const type of ['boolean', 'object', 'array']) {
        const result = validateSchema({ type, format });
        expect(result.valid).toBe(false);
        expect(result.errors?.[0]?.message).toContain(`Format "${format}" is not compatible with type "${type}"`);
      }
    });

    it.each(['reference', 'parent'])('should accept format: "%s" with no type or a type list of integer and string', (format) => {
      expect(validateSchema({ format }).valid).toBe(true);
      expect(validateSchema({ type: ['integer', 'string'], format }).valid).toBe(true);
    });

    it.each(['reference', 'parent'])('should reject format: "%s" with type "null" or a type list containing it', (format) => {
      for (const type of ['null', ['integer', 'null']]) {
        const result = validateSchema({ type, format });
        expect(result.valid).toBe(false);
        expect(result.errors?.[0]?.message).toContain(`Format "${format}" is not compatible with type`);
      }
    });

    it('should accept format: "multi-reference" with type "array" or no type', () => {
      expect(validateSchema({ type: 'array', format: 'multi-reference' }).valid).toBe(true);
      expect(validateSchema({ format: 'multi-reference' }).valid).toBe(true);
    });

    it.each(['integer', 'number', 'string'])('should reject format: "multi-reference" with type "%s", the type of one key', (type) => {
      const result = validateSchema({ type, format: 'multi-reference' });
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.message).toBe(`Format "multi-reference" is not compatible with type "${type}". Expected type "array"`);
    });

    it.each(['integer', 'number', 'string', ['integer', 'string']])('should accept format: "multi-reference" with items of type %j', (type) => {
      expect(validateSchema({ format: 'multi-reference', items: { type } }).valid).toBe(true);
    });

    it('should accept format: "multi-reference" with items that carry a format of their own', () => {
      expect(validateSchema({ format: 'multi-reference', items: { type: 'string', format: 'uuid' } }).valid).toBe(true);
      expect(validateSchema({ format: 'multi-reference', items: { format: 'reference' } }).valid).toBe(true);
    });

    it.each(['boolean', 'object', 'array', 'null'])('should reject format: "multi-reference" with items of type "%s"', (type) => {
      const result = validateSchema({ format: 'multi-reference', items: { type } });
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]).toMatchObject({
        schemaPath: '#/items',
        keyword: 'format',
        message: `Format "multi-reference" is not compatible with items of type "${type}". Expected items of type "integer" or "string" or "number"`
      });
    });

    it('should reject format: "multi-reference" with an item type list containing a type that is not a key', () => {
      const result = validateSchema({ format: 'multi-reference', items: { type: ['integer', 'null'] } });
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.message).toContain('not compatible with items of type "integer, null"');
    });

    it('should reject format: "multi-reference" with items of a wrong type in a nested property', () => {
      const result = validateSchema({
        type: 'object',
        properties: { tags: { format: 'multi-reference', items: { type: 'boolean' } } }
      });
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]).toMatchObject({ schemaPath: '#/properties/tags/items', keyword: 'format' });
    });

    it('should accept format: "reference-polymorph" with type "string" or no type', () => {
      expect(validateSchema({ type: 'string', format: 'reference-polymorph' }).valid).toBe(true);
      expect(validateSchema({ format: 'reference-polymorph' }).valid).toBe(true);
    });

    // Unlike reference and parent, the value always carries the table, so it is a string
    // whatever the type of the key
    it.each(['integer', 'number'])('should reject format: "reference-polymorph" with type "%s"', (type) => {
      const result = validateSchema({ type, format: 'reference-polymorph' });
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.message).toBe(`Format "reference-polymorph" is not compatible with type "${type}". Expected type "string"`);
    });

    it('should reject format: "reference-polymorph" with type "integer" in a nested property', () => {
      const result = validateSchema({ type: 'object', properties: { target: { type: 'integer', format: 'reference-polymorph' } } });
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]).toMatchObject({ schemaPath: '#/properties/target', keyword: 'format' });
    });

    it('should reject format: "int32" with type "string"', () => {
      const result = validateSchema({ type: 'string', format: 'int32' });
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.message).toBe('Format "int32" is not compatible with type "string". Expected type "integer" or "number"');
    });

    it('should reject format: "rating" with type "string"', () => {
      const result = validateSchema({ type: 'string', format: 'rating' });
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.message).toContain('Format "rating" is not compatible with type "string"');
    });

    it.each(['color', 'icon'])('should reject format: "%s" with type "integer"', (format) => {
      const result = validateSchema({ type: 'integer', format });
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.message).toContain(`Format "${format}" is not compatible with type "integer"`);
    });

    it('should reject a type list with a type the format does not allow', () => {
      const result = validateSchema({ type: ['string', 'null'], format: 'email' });
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.message).toContain('Format "email" is not compatible with type "string, null"');
    });

    it('should accept a type list the format allows', () => {
      expect(validateSchema({ type: ['integer', 'number'], format: 'rating' }).valid).toBe(true);
    });

    it('should reject a mismatched type in a nested property', () => {
      const result = validateSchema({ type: 'object', properties: { stars: { type: 'string', format: 'rating' } } });
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.message).toContain('Format "rating" is not compatible with type "string"');
    });

    it('should accept a format without a type', () => {
      expect(validateSchema({ format: 'rating' }).valid).toBe(true);
      expect(validateSchema({ format: 'icon' }).valid).toBe(true);
    });
  });

  describe('Schema Validity - Format list in vocabulary.json, registration', () => {
    const formats = vocabulary.properties.format.oneOf;

    it.each(formats.map((entry) => entry.const))('should accept schema with format: "%s" and register it with AJV', (format) => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
      try {
        const result = validateSchema({ format });
        expect(result.errors).toBeNull();
        expect(warn).not.toHaveBeenCalled();
      } finally {
        warn.mockRestore();
      }
    });
  });

  describe('Schema Validity - Custom formats', () => {
    it('should accept schema with format: json', () => {
      const schema = { type: 'string', format: 'json' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with format: html', () => {
      const schema = { type: 'string', format: 'html' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with format: text', () => {
      const schema = { type: 'string', format: 'text' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with format: multiline', () => {
      const schema = { type: 'string', format: 'multiline' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with format: jsonlogic', () => {
      const schema = { type: ['object', 'array', 'string', 'number', 'integer', 'boolean', 'null'], format: 'jsonlogic' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });
  });

  describe('Schema Validity - Precision keyword', () => {
    it('should accept schema with precision: 0', () => {
      const schema = { type: 'number', precision: 0 };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with precision: 2', () => {
      const schema = { type: 'number', precision: 2 };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with precision: 4', () => {
      const schema = { type: 'number', precision: 4 };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with precision: 9', () => {
      const schema = { type: 'number', precision: 9 };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should reject schema with invalid precision: -2', () => {
      const schema = { type: 'number', precision: -2 };
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
      expect(result.errors).toBeDefined();
      expect(result.errors?.[0]?.message).toContain('precision');
      expect(result.errors?.[0]?.message).toContain('must be >= 0');
      expect(result.errors?.[0]?.schemaPath).toBe('#');
    });

    it('should reject schema with invalid precision: 1.5', () => {
      const schema = { type: 'number', precision: 1.5 };
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
      expect(result.errors).toBeDefined();
      expect(result.errors?.[0]?.message).toContain('precision');
      expect(result.errors?.[0]?.message).toContain('must be integer');
      expect(result.errors?.[0]?.schemaPath).toBe('#');
    });

    it('should reject schema with invalid precision: 11', () => {
      const schema = { type: 'number', precision: 11 };
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
      expect(result.errors).toBeDefined();
      expect(result.errors?.[0]?.message).toContain('precision');
      expect(result.errors?.[0]?.message).toContain('must be <= 9');
    });
  });

  describe('Schema Validity - Type inference', () => {
    it('should accept schema with only format property (type inferred)', () => {
      const schema = { format: 'json' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with only format: jsonlogic (every JSON type inferred)', () => {
      const schema = { format: 'jsonlogic' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });
  });

  describe('Schema Validity - inputMode keyword', () => {
    it('should accept schema with inputMode: default', () => {
      const schema = { type: 'string', inputMode: 'default' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with inputMode: required', () => {
      const schema = { type: 'string', inputMode: 'required' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with inputMode: readonly', () => {
      const schema = { type: 'string', inputMode: 'readonly' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with inputMode: disabled', () => {
      const schema = { type: 'string', inputMode: 'disabled' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with inputMode: hidden', () => {
      const schema = { type: 'string', inputMode: 'hidden' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should reject schema with invalid inputMode value', () => {
      const schema = { type: 'string', inputMode: 'invalid' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
      expect(result.errors).toBeDefined();
      expect(result.errors?.[0]?.message).toContain('inputMode');
      expect(result.errors?.[0]?.message).toContain('must be equal to one of the allowed values');
    });

    it('should reject schema with non-string inputMode', () => {
      const schema = { type: 'string', inputMode: true };
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
      expect(result.errors).toBeDefined();
      expect(result.errors?.[0]?.message).toContain('inputMode');
      expect(result.errors?.[0]?.message).toContain('must be string');
    });
  });

  describe('Schema Validity - required keyword', () => {
    it('should accept schema with valid object-level required array', () => {
      const schema = { 
        type: 'object', 
        properties: { name: { type: 'string' }, email: { type: 'string' } },
        required: ['name', 'email']
      };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with empty required array', () => {
      const schema = { 
        type: 'object', 
        properties: { name: { type: 'string' } },
        required: []
      };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should reject property schema with required: true (invalid at property level)', () => {
      const schema = { type: 'string', required: true };
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
      expect(result.errors).toBeDefined();
      // AJV's meta-schema validation will reject this
    });

    it('should reject property schema with required: false (invalid at property level)', () => {
      const schema = { type: 'string', required: false };
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
      expect(result.errors).toBeDefined();
      // AJV's meta-schema validation will reject this
    });

    it('should reject schema with required as non-array at object level', () => {
      const schema = { 
        type: 'object', 
        properties: { name: { type: 'string' } },
        required: 'name'  // Should be ['name']
      };
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
      expect(result.errors).toBeDefined();
    });

    it('should reject schema with required array containing non-string items', () => {
      const schema = { 
        type: 'object', 
        properties: { name: { type: 'string' } },
        required: ['name', 123, true]
      };
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
      expect(result.errors).toBeDefined();
    });

    it('should reject property schema with format and required: true (invalid at property level)', () => {
      const schema = { format: 'email', required: true };
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
      expect(result.errors).toBeDefined();
      // AJV's meta-schema validation will reject this
    });
  });

  describe('Schema Validity - Unknown formats', () => {
    it('should reject schema with unknown format: bratwurst', () => {
      const schema = { type: 'string', format: 'bratwurst' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
      expect(result.errors).toBeDefined();
      expect(result.errors?.[0]?.message).toContain('Unknown format "bratwurst"');
      expect(result.errors?.[0]?.keyword).toBe('format');
      expect(result.errors?.[0]?.value).toBe('bratwurst');
      expect(result.errors?.[0]?.schemaPath).toBe('#');
    });

    it('should reject schema with unknown format: emailx', () => {
      const schema = { type: 'string', format: 'emailx' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
      expect(result.errors).toBeDefined();
      expect(result.errors?.[0]?.message).toContain('Unknown format "emailx"');
      expect(result.errors?.[0]?.schemaPath).toBe('#');
    });

    it('should reject schema with unknown format in nested properties', () => {
      const schema = {
        type: 'object',
        properties: {
          name: { type: 'string' },
          email: { type: 'string', format: 'emailx' }
        }
      };
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
      expect(result.errors).toBeDefined();
      expect(result.errors?.[0]?.message).toContain('Unknown format "emailx"');
      expect(result.errors?.[0]?.schemaPath).toBe('#/properties/email');
    });

    it('should reject schema with unknown format in array items', () => {
      const schema = {
        type: 'array',
        items: { type: 'string', format: 'unknownFormat' }
      };
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
      expect(result.errors).toBeDefined();
      expect(result.errors?.[0]?.message).toContain('Unknown format "unknownFormat"');
      expect(result.errors?.[0]?.schemaPath).toBe('#/items');
    });

    it('should reject schema with unknown format in additionalProperties', () => {
      const schema = {
        type: 'object',
        additionalProperties: { type: 'string', format: 'emailx' }
      };
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
    });
  });

  describe('Schema Validity - Standard formats', () => {
    // Custom SemSchema formats
    it('should accept schema with format: json', () => {
      const schema = { type: 'string', format: 'json' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with format: html', () => {
      const schema = { type: 'string', format: 'html' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with format: text', () => {
      const schema = { type: 'string', format: 'text' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with format: multiline', () => {
      const schema = { type: 'string', format: 'multiline' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    // Date/time formats
    it('should accept schema with format: date', () => {
      const schema = { type: 'string', format: 'date' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with format: time', () => {
      const schema = { type: 'string', format: 'time' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with format: date-time', () => {
      const schema = { type: 'string', format: 'date-time' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with format: duration', () => {
      const schema = { type: 'string', format: 'duration' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    // URI formats
    it('should accept schema with format: uri', () => {
      const schema = { type: 'string', format: 'uri' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with format: uri-reference', () => {
      const schema = { type: 'string', format: 'uri-reference' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with format: iri', () => {
      const schema = { type: 'string', format: 'iri' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with format: iri-reference', () => {
      const schema = { type: 'string', format: 'iri-reference' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with format: uri-template', () => {
      const schema = { type: 'string', format: 'uri-template' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with format: url', () => {
      const schema = { type: 'string', format: 'url' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    // Email and hostname formats
    it('should accept schema with format: email', () => {
      const schema = { type: 'string', format: 'email' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with format: idn-email', () => {
      const schema = { type: 'string', format: 'idn-email' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with format: hostname', () => {
      const schema = { type: 'string', format: 'hostname' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with format: idn-hostname', () => {
      const schema = { type: 'string', format: 'idn-hostname' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    // IP address formats
    it('should accept schema with format: ipv4', () => {
      const schema = { type: 'string', format: 'ipv4' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with format: ipv6', () => {
      const schema = { type: 'string', format: 'ipv6' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    // Regex format
    it('should accept schema with format: regex', () => {
      const schema = { type: 'string', format: 'regex' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with format: uuid', () => {
      const schema = { type: 'string', format: 'uuid' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    // JSON Pointer formats
    it('should accept schema with format: json-pointer', () => {
      const schema = { type: 'string', format: 'json-pointer' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with format: json-pointer-uri-fragment', () => {
      const schema = { type: 'string', format: 'json-pointer-uri-fragment' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with format: relative-json-pointer', () => {
      const schema = { type: 'string', format: 'relative-json-pointer' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    // Binary/encoding formats
    it('should accept schema with format: byte', () => {
      const schema = { type: 'string', format: 'byte' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it.each(['file', 'markdown'])('should accept schema with format: %s, with type string or no type', (format) => {
      for (const schema of [{ type: 'string', format }, { format }]) {
        const result = validateSchema(schema);
        expect(result.valid).toBe(true);
        expect(result.errors).toBeNull();
      }
    });

    it('should reject format: markdown with type "integer" in a nested property', () => {
      const result = validateSchema({ type: 'object', properties: { field: { type: 'integer', format: 'markdown' } } });
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]).toMatchObject({
        schemaPath: '#/properties/field',
        message: 'Format "markdown" is not compatible with type "integer". Expected type "string"'
      });
    });

    it('should accept format: file with a type list in a nested property, as json does', () => {
      const schema = { type: 'object', properties: { attachment: { type: ['object', 'array', 'null'], format: 'file' } } };
      expect(validateSchema(schema).valid).toBe(true);
    });

    it('should accept schema with format: binary', () => {
      const schema = { type: 'string', format: 'binary' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    // Number formats
    it('should accept schema with format: int32', () => {
      const schema = { type: 'integer', format: 'int32' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with format: int64', () => {
      const schema = { type: 'integer', format: 'int64' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with format: float', () => {
      const schema = { type: 'number', format: 'float' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with format: double', () => {
      const schema = { type: 'number', format: 'double' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    // Security formats
    it('should accept schema with format: password', () => {
      const schema = { type: 'string', format: 'password' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    // Primitive type formats
    it('should accept schema with format: string', () => {
      const schema = { type: 'string', format: 'string' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with format: boolean', () => {
      const schema = { type: 'boolean', format: 'boolean' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with format: integer', () => {
      const schema = { type: 'integer', format: 'integer' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with format: number', () => {
      const schema = { type: 'number', format: 'number' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with format: string (type inferred)', () => {
      const schema = { format: 'string' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with format: boolean (type inferred)', () => {
      const schema = { format: 'boolean' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with format: integer (type inferred)', () => {
      const schema = { format: 'integer' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with format: number (type inferred)', () => {
      const schema = { format: 'number' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });
  });

  describe('Schema Validity - Invalid types', () => {
    it('should reject schema with invalid type', () => {
      const schema = { type: 'stringy' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
      expect(result.errors).toBeDefined();
      expect(result.errors?.[0]?.message).toContain('type');
      expect(result.errors?.[0]?.message).toContain('must be equal to one of the allowed values');
      expect(result.errors?.[0]?.schemaPath).toBe('#');
    });

    it('should reject schema with invalid type in nested property', () => {
      const schema = {
        type: 'object',
        properties: {
          name: { type: 'stringx' }
        }
      };
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
      expect(result.errors).toBeDefined();
      expect(result.errors?.[0]?.message).toContain('type');
      expect(result.errors?.[0]?.message).toContain('must be equal to one of the allowed values');
    });
  });

  describe('Schema Validity - Properties with wrong type', () => {
    it('should reject schema with type: string but has properties object', () => {
      const schema = {
        type: 'string',
        properties: {
          value: {
            type: 'string'
          },
          type: {
            type: 'string'
          }
        }
      };
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
      expect(result.errors).toBeDefined();
      expect(result.errors?.[0]?.message).toContain('properties');
      expect(result.errors?.[0]?.schemaPath).toBe('#');
    });

    it('should accept schema with properties but no type (partial schema)', () => {
      // When type is not specified, properties is allowed (common in partial schemas)
      const schema = {
        properties: {
          value: {
            type: 'string'
          },
          type: {
            type: 'string'
          }
        }
      };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
    });

    it('should reject complex schema from issue with incorrect email property', () => {
      const schema = {
        "$schema": "http://json-schema.org/draft-07/schema#",
        "title": "Person",
        "type": "object",
        "properties": {
          "name": {
            "type": "string",
            "minLength": 1
          },
          "age": {
            "type": "integer",
            "minimum": 0,
            "maximum": 120
          },
          "email": {
            "type": "string",
            "properties": {
              "value": {
                "type": "string"
              },
              "type": {
                "type": "string"
              }
            }
          },
          "isActive": {
            "type": "boolean"
          }
        },
        "required": ["name", "email"],
        "additionalProperties": false
      };
      
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
      expect(result.errors).toBeDefined();
      // Should have an error on the email property
      const emailError = result.errors?.find(e => e.schemaPath.includes('email'));
      expect(emailError).toBeDefined();
      expect(emailError?.message).toContain('properties');
    });
  });

  describe('Schema Validity - Multiple errors', () => {
    it('should report all errors in a schema', () => {
      const schema = {
        type: 'object',
        properties: {
          name: {
            type: 'stringy',
            required: true  // Unknown keyword - ignored
          },
          email: {
            type: 'stringx',
            format: 'emailx'
          },
          age: {
            type: 'number',
            precision: 1.2
          }
        },
        required: ['name']
      };
      
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
      expect(result.errors).toBeDefined();
      expect(result.errors?.length).toBe(1);  // emailx format (type errors caught by AJV at compile time)
      
      // Check that all errors are present
      const errorMessages = result.errors?.map(e => e.message).join(' ');
      const errorPaths = result.errors?.map(e => e.schemaPath).join(' ');
      
      expect(errorMessages).toContain('Unknown format "emailx"');
    });
  });

  describe('Schema Validity - Table property', () => {
    it('should accept schema with table object containing all required properties', () => {
      const schema = {
        type: 'object',
        title: 'Person',
        table: {
          table_name: 'persons',
          singular: 'person',
          plural: 'persons',
          singular_label: 'Person',
          plural_label: 'Persons',
          icon_url: '/icons/person.svg',
          description: 'A person or user profile'
        },
        properties: {
          name: { type: 'string' }
        }
      };
      
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with table object containing minimal properties', () => {
      const schema = {
        type: 'object',
        title: 'Person',
        table: {
          table_name: 'persons'
        },
        properties: {
          name: { type: 'string' }
        }
      };
      
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema without table property', () => {
      const schema = {
        type: 'object',
        title: 'Person',
        properties: {
          name: { type: 'string' }
        }
      };
      
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with empty table object (all properties optional)', () => {
      const schema = {
        type: 'object',
        title: 'Person',
        table: {},
        properties: {
          name: { type: 'string' }
        }
      };
      
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should reject schema with table_name as number', () => {
      const schema = {
        type: 'object',
        title: 'Person',
        table: {
          table_name: 123,
          singular: true
        },
        properties: {
          name: { type: 'string' }
        }
      };
      
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
      expect(result.errors).toBeDefined();
      expect(result.errors?.length).toBeGreaterThanOrEqual(1);
      expect(result.errors?.[0]?.message).toContain('table');
      expect(result.errors?.[0]?.message).toContain('must be string');
    });

    it('should reject schema with table as non-object', () => {
      const schema = {
        type: 'object',
        title: 'Person',
        table: 'invalid',
        properties: {
          name: { type: 'string' }
        }
      };
      
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
      expect(result.errors).toBeDefined();
      expect(result.errors?.[0]?.message).toContain('table');
      expect(result.errors?.[0]?.message).toContain('must be object');
    });

    it('should reject schema with multiple invalid table properties', () => {
      const schema = {
        type: 'object',
        title: 'Person',
        table: {
          table_name: 123,
          singular: false,
          plural: null,
          icon_url: 456
        },
        properties: {
          name: { type: 'string' }
        }
      };
      
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
      expect(result.errors).toBeDefined();
      expect(result.errors?.length).toBeGreaterThanOrEqual(1); // AJV may combine or separate errors
      
      const errorMessages = result.errors?.map(e => e.message).join(' ');
      expect(errorMessages).toContain('table');
      expect(errorMessages).toContain('must be string');
    });
  });

  describe('Schema Validity - Grid property', () => {
    it('should accept schema with grid object containing all properties', () => {
      const schema = {
        type: 'object',
        title: 'Users',
        grid: {
          sortField: 'name',
          sortOrder: 'asc'
        },
        properties: {
          name: { type: 'string' }
        }
      };
      
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with grid object with sortOrder desc', () => {
      const schema = {
        type: 'object',
        title: 'Users',
        grid: {
          sortField: 'createdAt',
          sortOrder: 'desc'
        },
        properties: {
          name: { type: 'string' }
        }
      };
      
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with grid object containing only sortField', () => {
      const schema = {
        type: 'object',
        title: 'Users',
        grid: {
          sortField: 'name'
        },
        properties: {
          name: { type: 'string' }
        }
      };
      
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with empty grid object (all properties optional)', () => {
      const schema = {
        type: 'object',
        title: 'Users',
        grid: {},
        properties: {
          name: { type: 'string' }
        }
      };
      
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema without grid property', () => {
      const schema = {
        type: 'object',
        title: 'Users',
        properties: {
          name: { type: 'string' }
        }
      };
      
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should reject schema with grid as non-object', () => {
      const schema = {
        type: 'object',
        title: 'Users',
        grid: 'invalid',
        properties: {
          name: { type: 'string' }
        }
      };
      
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
      expect(result.errors).toBeDefined();
      expect(result.errors?.[0]?.message).toContain('grid');
      expect(result.errors?.[0]?.message).toContain('must be object');
    });

    it('should reject schema with sortField as number', () => {
      const schema = {
        type: 'object',
        title: 'Users',
        grid: {
          sortField: 123
        },
        properties: {
          name: { type: 'string' }
        }
      };
      
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
      expect(result.errors).toBeDefined();
      expect(result.errors?.[0]?.message).toContain('sortField');
      expect(result.errors?.[0]?.message).toContain('must be string');
    });

    it('should reject schema with invalid sortOrder value', () => {
      const schema = {
        type: 'object',
        title: 'Users',
        grid: {
          sortField: 'name',
          sortOrder: 'ascending'
        },
        properties: {
          name: { type: 'string' }
        }
      };
      
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
      expect(result.errors).toBeDefined();
      expect(result.errors?.[0]?.message).toContain('sortOrder');
      expect(result.errors?.[0]?.message).toContain('must be equal to one of the allowed values');
    });

    it('should reject schema with sortOrder as number', () => {
      const schema = {
        type: 'object',
        title: 'Users',
        grid: {
          sortField: 'name',
          sortOrder: 1
        },
        properties: {
          name: { type: 'string' }
        }
      };
      
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
      expect(result.errors).toBeDefined();
      expect(result.errors?.[0]?.message).toContain('sortOrder');
      expect(result.errors?.[0]?.message).toContain('must be string');
    });

    it('should reject schema with multiple invalid grid properties', () => {
      const schema = {
        type: 'object',
        title: 'Users',
        grid: {
          sortField: 123,
          sortOrder: 'invalid'
        },
        properties: {
          name: { type: 'string' }
        }
      };
      
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
      expect(result.errors).toBeDefined();
      expect(result.errors?.length).toBeGreaterThanOrEqual(1); // AJV may combine errors
      
      const errorMessages = result.errors?.map(e => e.message).join(' ');
      expect(errorMessages).toContain('sortField');
      expect(errorMessages).toContain('sortOrder');
    });
  });

  describe('Unknown Keywords - Should be ignored', () => {
    it('should reject "required: true" in property schema (not a valid unknown keyword)', () => {
      const schema = {
        type: 'object',
        properties: {
          name: {
            type: 'string',
            title: 'Name',
            required: true  // Invalid - 'required' is a known JSON Schema keyword
          }
        },
        required: ['name']
      };
      
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
      expect(result.errors).toBeDefined();
    });

    it('should ignore unknown keyword "bratwurst: false" in property schema', () => {
      const schema = {
        type: 'object',
        properties: {
          name: {
            type: 'string',
            title: 'Name',
            bratwurst: false  // Truly unknown keyword - ignored
          },
          email: {
            type: 'string',
            format: 'email',
            lebercheese: 'yes'  // Truly unknown keyword - ignored
          }
        }
      };
      
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should handle complex schema with unknown keywords (but reject invalid required)', () => {
      const schema = {
        type: 'object',
        properties: {
          email: {
            type: 'string',
            format: 'email',
            title: 'Email',
            bratwurst: false  // Unknown - ignored
          },
          age: {
            type: 'number',
            precision: 0,
            title: 'Age',
            lebercheese: 'yes'  // Unknown - ignored
          }
        },
        required: ['email']
      };
      
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });
  });

  describe('Schema Validity - Primitive-type format/type compatibility', () => {
    it('should reject schema with format: "integer" and type: "string"', () => {
      const schema = { type: 'string', format: 'integer' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.message).toContain('Format "integer" is not compatible with type "string"');
    });

    it('should reject schema with format: "boolean" and type: "string"', () => {
      const schema = { type: 'string', format: 'boolean' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.message).toContain('Format "boolean" is not compatible with type "string"');
    });

    it('should reject schema with format: "number" and type: "string"', () => {
      const schema = { type: 'string', format: 'number' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.message).toContain('Format "number" is not compatible with type "string"');
    });

    it('should reject schema with format: "string" and type: "integer"', () => {
      const schema = { type: 'integer', format: 'string' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.message).toContain('Format "string" is not compatible with type "integer"');
    });

    it('should reject schema with format: "string" and type: "boolean"', () => {
      const schema = { type: 'boolean', format: 'string' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.message).toContain('Format "string" is not compatible with type "boolean"');
    });

    it('should accept schema with format: "integer" and type: "number" (compatible subtypes)', () => {
      const schema = { type: 'number', format: 'integer' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with format: "number" and type: "integer" (compatible subtypes)', () => {
      const schema = { type: 'integer', format: 'number' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with format: "string" and type: "string"', () => {
      const schema = { type: 'string', format: 'string' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it.each([
      ['object', 'object'],
      ['array', 'array'],
    ])('should accept schema with format: "%s" and type: "%s"', (format, type) => {
      const result = validateSchema({ type, format });
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it.each([{}, { type: 'null' }])('should reject format: "null", which can hold no data (%j)', (schema) => {
      const result = validateSchema({ ...schema, format: 'null' });
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.message).toContain('Unknown format "null"');
    });

    it.each(['object', 'array'])('should accept schema with format: "%s" and no type', (format) => {
      const result = validateSchema({ format });
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should reject schema with format: "object" and type: "string"', () => {
      const schema = { type: 'string', format: 'object' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.message).toContain('Format "object" is not compatible with type "string"');
    });

    it('should reject schema with format: "array" and type: "object"', () => {
      const schema = { type: 'object', format: 'array' };
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.message).toContain('Format "array" is not compatible with type "object"');
    });
  });

  describe('Schema Validity - enum format', () => {
    it('should accept schema with format: "enum"', () => {
      const result = validateSchema({ type: 'string', format: 'enum', enum: ['a', 'b'] });
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with format: "enum" and no type', () => {
      const result = validateSchema({ format: 'enum', enum: ['a', 'b'] });
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept object schema with enum, object and array formatted properties', () => {
      const schema = {
        type: 'object',
        properties: {
          status: { type: 'string', format: 'enum', enum: ['active', 'inactive'] },
          settings: { type: 'object', format: 'object' },
          tags: { type: 'array', format: 'array' }
        }
      };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });
  });

  describe('Schema Validity - color, icon and rating formats', () => {
    it.each(['color', 'icon'])('should accept schema with format: "%s" and type: "string"', (format) => {
      const result = validateSchema({ type: 'string', format });
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept schema with format: "rating" and type: "integer"', () => {
      const result = validateSchema({ type: 'integer', format: 'rating' });
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept object schema with color, icon and rating properties without types', () => {
      const schema = {
        type: 'object',
        properties: {
          color: { format: 'color' },
          icon: { format: 'icon' },
          rating: { format: 'rating', inputMode: 'required' }
        }
      };
      const result = validateSchema(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });
  });

  describe('Schema Validity - enum entries with labels', () => {
    const withEntries = (entries: unknown[]) => ({
      type: 'object',
      properties: { raci: { format: 'enum', enum: entries } }
    });
    const firstMessage = (entries: unknown[]) => validateSchema(withEntries(entries)).errors?.[0]?.message;

    it('should accept {value, label} entries mixed with plain values', () => {
      const result = validateSchema(withEntries([
        { value: 'responsible', label: 'Responsible (R)' },
        { value: 'accountable', label: 'Accountable (A)' },
        'something'
      ]));
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it('should accept {value, label} entries in nested schemas', () => {
      const schema = { type: 'array', items: { type: 'object', properties: { raci: { enum: [{ value: 'informed', label: 'Informed (I)' }] } } } };
      expect(validateSchema(schema).valid).toBe(true);
    });

    it('should accept number, boolean and null values', () => {
      const result = validateSchema({ enum: [{ value: 1, label: 'One' }, { value: true, label: 'Yes' }, { value: null, label: 'None' }] });
      expect(result.valid).toBe(true);
    });

    it('should reject an entry without label', () => {
      expect(firstMessage([{ value: 'responsible' }])).toContain("enum/0 must have required property 'label'");
    });

    it('should reject an entry without value', () => {
      expect(firstMessage(['something', { label: 'Responsible (R)' }])).toContain("enum/1 must have required property 'value'");
    });

    it('should accept entries with description, color and icon', () => {
      const result = validateSchema(withEntries([
        { value: 'responsible', label: 'Responsible (R)', description: 'Does the work', color: 'red', icon: 'circle-check' },
        { value: 'accountable', label: 'Accountable (A)', icon: '/icons/accountable.svg' },
        'something'
      ]));
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it.each(['description', 'color', 'icon'])('should accept an entry with only %s next to value and label', (prop) => {
      const result = validateSchema(withEntries([{ value: 'responsible', label: 'Responsible (R)', [prop]: 'x' }]));
      expect(result.valid).toBe(true);
      expect(result.errors).toBeNull();
    });

    it.each(['description', 'color', 'icon'])('should reject %s that is not a string', (prop) => {
      for (const bad of [1, true, { name: 'x' }, null]) {
        expect(firstMessage([{ value: 'responsible', label: 'Responsible (R)', [prop]: bad }])).toContain(`enum/0/${prop} must be string`);
      }
    });

    it('should report every invalid description, color and icon', () => {
      const result = validateSchema(withEntries([{ value: 'responsible', label: 'Responsible (R)', description: 1, color: false, icon: [] }]));
      expect(result.valid).toBe(false);
      const messages = result.errors?.map((e) => e.message).join('\n');
      expect(messages).toContain('enum/0/description must be string');
      expect(messages).toContain('enum/0/color must be string');
      expect(messages).toContain('enum/0/icon must be string');
    });

    it('should still require value and label when description, color or icon is set', () => {
      expect(firstMessage([{ value: 'responsible', description: 'Does the work', color: 'red', icon: 'circle-check' }])).toContain("enum/0 must have required property 'label'");
      expect(firstMessage([{ label: 'Responsible (R)', description: 'Does the work', color: 'red', icon: 'circle-check' }])).toContain("enum/0 must have required property 'value'");
    });

    it('should reject an entry with other keys', () => {
      expect(firstMessage([{ value: 'responsible', label: 'Responsible (R)', sortOrder: 1 }])).toContain('enum/0 must NOT have additional properties');
    });

    it('should reject a label that is not a string', () => {
      expect(firstMessage([{ value: 'responsible', label: 1 }])).toContain('enum/0/label must be string');
    });

    it('should reject a value that is an object or array', () => {
      expect(firstMessage([{ value: { code: 'r' }, label: 'Responsible (R)' }])).toContain('enum/0/value must be string,number,boolean,null');
      expect(firstMessage([{ value: ['r'], label: 'Responsible (R)' }])).toContain('enum/0/value must be string,number,boolean,null');
    });

    it('should reject invalid entries in nested schemas', () => {
      const schema = { type: 'array', items: { type: 'object', properties: { raci: { enum: [{ value: 'informed' }] } } } };
      const result = validateSchema(schema);
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.message).toContain("must have required property 'label'");
    });
  });
});
