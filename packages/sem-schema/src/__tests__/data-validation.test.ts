/**
 * Tests for data validation using SemSchema vocabulary
 * These tests verify that data correctly validates against schemas using custom keywords
 */
import { validateData } from '../api';

describe('Data Validation Tests', () => {
  describe('Format: json', () => {
    it('should validate valid JSON string', () => {
      const schema = { type: 'string', format: 'json' };
      
      expect(validateData('{"key": "value"}', schema).valid).toBe(true);
      expect(validateData('[]', schema).valid).toBe(true);
      expect(validateData('["x","y"]', schema).valid).toBe(true);
      expect(validateData('[1,2,3]', schema).valid).toBe(true);
      expect(validateData('123', schema).valid).toBe(true);
      expect(validateData('"string"', schema).valid).toBe(true);
    });

    it('should reject invalid JSON string', () => {
      const schema = { type: 'string', format: 'json' };

      expect(validateData('{invalid json}', schema).valid).toBe(false);
      expect(validateData('{"incomplete":', schema).valid).toBe(false);
    });

    // get_schema emits json properties with every JSON type
    const JSON_TYPES = ['object', 'array', 'string', 'number', 'integer', 'boolean', 'null'];
    const jsonSchema = { type: JSON_TYPES, format: 'json' };
    const messages = (data: unknown, schema: object = jsonSchema) =>
      (validateData(data, schema).errors ?? []).map((e: any) => e.message);

    it('should accept parsed JSON values', () => {
      expect(validateData({ key: 'value', list: [1, true, null] }, jsonSchema).valid).toBe(true);
      expect(validateData([], jsonSchema).valid).toBe(true);
      expect(validateData(42, jsonSchema).valid).toBe(true);
      expect(validateData(false, jsonSchema).valid).toBe(true);
      expect(validateData(null, jsonSchema).valid).toBe(true);
    });

    it('should accept the same object referenced twice (not circular)', () => {
      const shared = { a: 1 };
      expect(validateData({ first: shared, second: shared }, jsonSchema).valid).toBe(true);
    });

    it('should explain why JSON text does not parse', () => {
      const [message] = messages('{"incomplete":');
      expect(message).toMatch(/^must be valid JSON: .+/);
    });

    it('should reject values that are not JSON, naming where they are', () => {
      expect(messages({ a: [1, NaN] })).toEqual(['NaN is not valid JSON at /a/1']);
      expect(messages({ a: Infinity })).toEqual(['Infinity is not valid JSON at /a']);
      expect(messages({ a: undefined })).toEqual(['undefined is not valid JSON at /a']);
      expect(messages({ a: () => 1 })).toEqual(['a function is not valid JSON at /a']);
      expect(messages({ a: BigInt(1) })).toEqual(['a BigInt is not valid JSON at /a']);
      expect(messages({ a: new Date(0) })).toEqual(['a Date instance is not valid JSON at /a']);
      expect(messages([new Map()])).toEqual(['a Map instance is not valid JSON at /0']);
      expect(messages([1, , 3])).toEqual(['undefined is not valid JSON at /1']);
    });

    it('should reject circular references', () => {
      const node: any = { name: 'node' };
      node.self = node;
      expect(messages(node)).toEqual(['a circular reference is not valid JSON at /self']);
    });

    it('should report errors as format errors on the property', () => {
      const schema = { type: 'object', properties: { config: jsonSchema } };
      const result = validateData({ config: { a: NaN } }, schema);
      expect(result.valid).toBe(false);
      expect(result.errors).toHaveLength(1);
      expect(result.errors?.[0]).toMatchObject({
        keyword: 'format',
        instancePath: '/config',
        params: { format: 'json', path: '/a' },
        message: 'NaN is not valid JSON at /a'
      });
    });
  });

  describe('Format: html', () => {
    it('should validate HTML string', () => {
      const schema = { type: 'string', format: 'html' };
      
      expect(validateData('<p>Hello</p>', schema).valid).toBe(true);
      expect(validateData('<div>World</div>', schema).valid).toBe(true);
      expect(validateData('<a href="#">Link</a>', schema).valid).toBe(true);
    });

    it('should reject non-HTML string', () => {
      const schema = { type: 'string', format: 'html' };
      
      expect(validateData('Just plain text', schema).valid).toBe(false);
      expect(validateData('No tags here', schema).valid).toBe(false);
    });
  });

  describe('Format: text', () => {
    it('should validate single-line text strings', () => {
      const schema = { type: 'string', format: 'text' };

      expect(validateData('Single line', schema).valid).toBe(true);
      expect(validateData('', schema).valid).toBe(true);
    });
  });

  describe('Format: multiline', () => {
    it('should validate strings including multiline content', () => {
      const schema = { type: 'string', format: 'multiline' };

      expect(validateData('Single line', schema).valid).toBe(true);
      expect(validateData('Multi\nline\ntext', schema).valid).toBe(true);
      expect(validateData('', schema).valid).toBe(true);
    });
  });

  describe('Format: code', () => {
    it('should validate code strings', () => {
      const schema = { type: 'string', format: 'code' };
      
      expect(validateData('const x = 1;', schema).valid).toBe(true);
      expect(validateData('function test() { return true; }', schema).valid).toBe(true);
      expect(validateData('Multi\nline\ncode', schema).valid).toBe(true);
      expect(validateData('', schema).valid).toBe(true);
    });
  });

  // Rules every format gets: inputMode required rejects an empty, missing or null value;
  // an optional, readonly, disabled or hidden field accepts an empty one
  const describeInputModeRules = (format: string, valid: unknown) => {
    const fieldWith = (props: Record<string, unknown>) => ({
      type: 'object',
      properties: { field: { format, ...props } }
    });

    it('should reject an empty, missing or null value when required', () => {
      for (const data of [{ field: '' }, {}, { field: null }]) {
        const result = validateData(data, fieldWith({ inputMode: 'required' }));
        expect(result.valid).toBe(false);
        expect(result.errors?.some((e) => e.keyword === 'inputMode')).toBe(true);
      }
    });

    it('should report only "must not be empty" for an empty required value', () => {
      const result = validateData({ field: '' }, fieldWith({ inputMode: 'required' }));
      expect(result.errors).toHaveLength(1);
      expect(result.errors?.[0]).toMatchObject({ keyword: 'inputMode', message: 'must not be empty', instancePath: '/field' });
    });

    it('should accept a non-empty value when required', () => {
      expect(validateData({ field: valid }, fieldWith({ inputMode: 'required' })).valid).toBe(true);
    });

    it('should accept an empty value when not required', () => {
      expect(validateData({ field: '' }, fieldWith({})).valid).toBe(true);
      expect(validateData({ field: '' }, fieldWith({ inputMode: 'default' })).valid).toBe(true);
    });

    it.each(['readonly', 'disabled', 'hidden'])('should accept an empty and a valid value when %s', (inputMode) => {
      expect(validateData({ field: '' }, fieldWith({ inputMode })).valid).toBe(true);
      expect(validateData({ field: valid }, fieldWith({ inputMode })).valid).toBe(true);
    });
  };

  describe('Format: markdown', () => {
    it.each([
      '# Title',
      '**bold** and _italic_',
      '- one\n- two\n\n1. first',
      '[link](https://example.com) and `code`',
      '<b>raw HTML is valid Markdown</b>',
      'plain text',
      ''
    ])('should accept any string (%j)', (value) => {
      expect(validateData(value, { format: 'markdown' }).valid).toBe(true);
      expect(validateData(value, { type: 'string', format: 'markdown' }).valid).toBe(true);
    });

    it.each([1, true, { text: '# Notes' }, ['# Notes']])('should reject %j, which is not a string', (value) => {
      const result = validateData(value, { format: 'markdown' });
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.keyword).toBe('type');
    });

    describeInputModeRules('markdown', '# Notes');
  });

  describe('Format: byte', () => {
    it.each(['', 'SGVsbG8=', 'aGk=', 'QUJD', 'a+/9'])('should accept base64 (%j)', (value) => {
      expect(validateData(value, { format: 'byte' }).valid).toBe(true);
    });

    // The ajv-formats validator SemSchema replaces matched its regex per line, so these passed
    it.each([
      'not base64!\n',
      'DROP TABLE users;\n',
      'SGVsbG8=\n',
      '\nSGVsbG8=',
      'SGVs\nbG8=',
      'SGVsbG8=\r\n',
      'SGVsbG8=\nnot base64!'
    ])('should reject %j, which has a line break', (value) => {
      const result = validateData(value, { format: 'byte' });
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]).toMatchObject({ keyword: 'format', message: 'must match format "byte"' });
    });

    it.each(['SGVsbG8', 'a-_9', '====', 'not base64!'])('should reject %j, which is not base64', (value) => {
      expect(validateData(value, { format: 'byte' }).valid).toBe(false);
    });
  });

  describe('Format: file', () => {
    const metadata = { name: 'report.pdf', content_type: 'application/pdf', size: 52133, url: 'https://example.com/report.pdf' };
    const messages = (data: unknown, schema: object = { format: 'file' }) =>
      (validateData(data, schema).errors ?? []).map((e: any) => e.message);

    it('should accept file metadata as a parsed JSON value', () => {
      expect(validateData(metadata, { format: 'file' }).valid).toBe(true);
      expect(validateData([metadata, { name: 'b.png', size: 10 }], { format: 'file' }).valid).toBe(true);
      expect(validateData({}, { format: 'file' }).valid).toBe(true);
    });

    it('should accept file metadata as JSON text', () => {
      expect(validateData(JSON.stringify(metadata), { format: 'file' }).valid).toBe(true);
      expect(validateData('[{"name":"a.png"}]', { format: 'file' }).valid).toBe(true);
    });

    it('should infer every JSON type when no type is given, as json does', () => {
      for (const value of [42, 1.5, true, null, '"report.pdf"', [], {}]) {
        expect(validateData(value, { format: 'file' }).valid).toBe(true);
      }
    });

    it('should apply a declared type', () => {
      const result = validateData('{"name":"a.png"}', { type: 'object', format: 'file' });
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.keyword).toBe('type');
      expect(validateData(metadata, { type: 'object', format: 'file' }).valid).toBe(true);
    });

    it('should reject JSON text that does not parse, and explain why', () => {
      for (const text of ['{"name":', 'report.pdf', '{name: "a.png"}']) {
        const [message] = messages(text);
        expect(message).toMatch(/^must be valid JSON: .+/);
      }
    });

    it('should reject values that are not JSON, naming where they are', () => {
      expect(messages({ ...metadata, size: NaN })).toEqual(['NaN is not valid JSON at /size']);
      expect(messages({ ...metadata, uploaded_at: new Date(0) })).toEqual(['a Date instance is not valid JSON at /uploaded_at']);
      expect(messages({ ...metadata, size: BigInt(1) })).toEqual(['a BigInt is not valid JSON at /size']);
      expect(messages([metadata, undefined])).toEqual(['undefined is not valid JSON at /1']);
    });

    it('should report errors as file format errors on the property', () => {
      const schema = { type: 'object', properties: { attachment: { format: 'file' } } };
      const result = validateData({ attachment: { ...metadata, size: NaN } }, schema);
      expect(result.valid).toBe(false);
      expect(result.errors).toHaveLength(1);
      expect(result.errors?.[0]).toMatchObject({
        keyword: 'format',
        instancePath: '/attachment',
        params: { format: 'file', path: '/size' },
        message: 'NaN is not valid JSON at /size'
      });
    });

    it('should validate the same as json', () => {
      const circular: any = { name: 'a.png' };
      circular.self = circular;
      const values = [metadata, JSON.stringify(metadata), '{"name":', 'report.pdf', '', 42, null, [1, , 3], { size: NaN }, { f: () => 1 }, new Map(), circular];
      for (const value of values) {
        expect(messages(value, { format: 'file' })).toEqual(messages(value, { format: 'json' }));
      }
    });

    it.each(['default', 'required', 'readonly', 'disabled', 'hidden'])('should reject metadata that is not JSON when %s', (inputMode) => {
      const schema = { type: 'object', properties: { field: { format: 'file', inputMode } } };
      for (const value of [{ ...metadata, size: NaN }, '{"name":']) {
        const result = validateData({ field: value }, schema);
        expect(result.valid).toBe(false);
        expect(result.errors?.[0]?.keyword).toBe('format');
      }
    });

    describeInputModeRules('file', metadata);
  });

  // The kinds are checked as jsonlogic is, for now (docs/jsonlogic-validation-plan.md)
  const jsonlogicMessages = (data: unknown, format: string) =>
    (validateData(data, { format }).errors ?? []).map((e: any) => e.message);

  const ruleSamples: unknown[] = [
    { no_such_operator: [1] },
    { '==': [1] },
    { '==': [{ var: '$no_such_variable' }, 1] },
    { if: [{ '>': [{ var: 'a' }, 1] }, 'required', 'hidden'] },
    [{ code: '99001', message: 'Too big', jsonlogic: { '>': [{ var: 'a' }, 1] } }],
    [{ code: '12', message: 'Bad code', jsonlogic: true }],
    [{ name: 'total', jsonlogic: { '*': [{ var: 'a' }, 2] } }],
    [{ jsonlogic: true }],
    { a: 1, b: 2 },
    true,
    42,
    null,
    {},
    '',
    '{"==": [{"var": "a"}, 1]}',
    '{"==":',
    { a: NaN }
  ];

  describe.each([
    ['jsonlogic-select', { '==': [{ var: 'owner_id' }, { var: '$user_id' }] }],
    ['jsonlogic-validation', [{ code: '99001', message: 'End must be after start', jsonlogic: { '>': [{ var: 'end' }, { var: 'start' }] } }]],
    ['jsonlogic-computed', [{ name: 'total', jsonlogic: { '*': [{ var: 'price' }, { var: 'quantity' }] } }]],
    ['jsonlogic-input-type', { if: [{ in: [{ var: 'format' }, ['reference', 'parent']] }, 'required', 'hidden'] }]
  ])('Format: %s', (format, sample) => {
    it('should accept a value as parsed JSON and as JSON text', () => {
      expect(validateData(sample, { format }).valid).toBe(true);
      expect(validateData(JSON.stringify(sample), { format }).valid).toBe(true);
    });

    it('should validate the same as jsonlogic', () => {
      for (const value of [sample, ...ruleSamples]) {
        expect(jsonlogicMessages(value, format)).toEqual(jsonlogicMessages(value, 'jsonlogic'));
      }
    });

    it('should report errors as format errors of its own format on the property', () => {
      const schema = { type: 'object', properties: { rule: { format } } };
      const result = validateData({ rule: { no_such_operator: [1] } }, schema);
      expect(result.errors).toHaveLength(1);
      expect(result.errors?.[0]).toMatchObject({ keyword: 'format', instancePath: '/rule', params: { format, path: '' } });
      expect(result.errors?.[0]?.message).toMatch(/^unknown operator "no_such_operator"/);
    });

    it.each(['default', 'required', 'readonly', 'disabled', 'hidden'])('should reject an invalid rule when %s', (inputMode) => {
      const schema = { type: 'object', properties: { field: { format, inputMode } } };
      for (const value of [{ no_such_operator: [1] }, '{"==":']) {
        const result = validateData({ field: value }, schema);
        expect(result.valid).toBe(false);
        expect(result.errors?.[0]?.keyword).toBe('format');
      }
    });

    describeInputModeRules(format, sample);
  });

  describe.each(['jsonlogic-filter', 'jsonlogic-rollup'])('Format: %s', (format) => {
    const rule = { '==': [{ var: 'status' }, 'open'] };
    const sample = { other_property: 'not checked yet', filter: rule };
    const messages = (data: unknown) => jsonlogicMessages(data, format);

    it('should accept a definition as parsed JSON and as JSON text', () => {
      expect(validateData(sample, { format }).valid).toBe(true);
      expect(validateData(JSON.stringify(sample), { format }).valid).toBe(true);
    });

    it('should read filter as a property, not as the JsonLogic filter operator', () => {
      expect(validateData({ filter: rule }, { format }).valid).toBe(true);
    });

    it.each([[{}], [{ other_property: 1 }], [null], [''], ['   ']])('should accept %j, which has no rule', (value) => {
      expect(validateData(value, { format }).valid).toBe(true);
    });

    it.each([[42], [true], [[rule]], ['"text"'], ['[1]']])('should reject %j, which is not an object', (value) => {
      expect(messages(value)).toEqual(['must be an object with its JsonLogic rule under "filter"']);
    });

    it('should reject JSON text that does not parse, and explain why', () => {
      for (const text of ['{"filter":', 'status']) {
        expect(messages(text)[0]).toMatch(/^must be valid JSON: .+/);
      }
    });

    it('should validate the rule under filter the same as jsonlogic, at /filter', () => {
      for (const value of ruleSamples) {
        if (typeof value === 'string') continue; // JSON text is a string literal inside a definition
        const asRule = (validateData(value, { format: 'jsonlogic' }).errors ?? []).map((e: any) => {
          const path = e.params.path as string;
          const message = path ? (e.message as string).slice(0, -` at ${path}`.length) : e.message;
          return { path: `/filter${path}`, message: `${message} at /filter${path}` };
        });
        const inDefinition = (validateData({ filter: value }, { format }).errors ?? []).map((e: any) => ({ path: e.params.path, message: e.message }));
        expect(inDefinition).toEqual(asRule);
      }
    });

    it('should report errors as format errors of its own format on the property', () => {
      const schema = { type: 'object', properties: { definition: { format } } };
      const result = validateData({ definition: { filter: { no_such_operator: [1] } } }, schema);
      expect(result.errors).toHaveLength(1);
      expect(result.errors?.[0]).toMatchObject({ keyword: 'format', instancePath: '/definition', params: { format, path: '/filter' } });
    });

    it.each(['default', 'required', 'readonly', 'disabled', 'hidden'])('should reject an invalid definition when %s', (inputMode) => {
      const schema = { type: 'object', properties: { field: { format, inputMode } } };
      for (const value of [{ filter: { no_such_operator: [1] } }, 42, '{"filter":']) {
        const result = validateData({ field: value }, schema);
        expect(result.valid).toBe(false);
        expect(result.errors?.[0]?.keyword).toBe('format');
      }
    });

    describeInputModeRules(format, sample);
  });

  describe('Format: jsonata', () => {
    it('should validate jsonata strings', () => {
      const schema = { type: 'string', format: 'jsonata' };
      
      expect(validateData('$.fieldName', schema).valid).toBe(true);
      expect(validateData('$sum(items.price)', schema).valid).toBe(true);
      expect(validateData('items[price > 10]', schema).valid).toBe(true);
      expect(validateData('', schema).valid).toBe(true);
    });
  });

  describe('Format: jsonlogic', () => {
    // get_schema emits jsonlogic properties with the same union type as json
    const JSON_TYPES = ['object', 'array', 'string', 'number', 'integer', 'boolean', 'null'];
    const ruleSchema = { type: JSON_TYPES, format: 'jsonlogic' };
    const formSchema = (inputMode = 'default') => ({
      type: 'object',
      properties: { rule: { type: JSON_TYPES, format: 'jsonlogic', default: {}, inputMode } }
    });
    const messages = (data: unknown, schema: object = ruleSchema) =>
      (validateData(data, schema).errors ?? []).map((e: any) => e.message);

    describe('valid rules', () => {
      it('should accept rules stored as JSON (objects, arrays, literals)', () => {
        // Rules shipped in the backend (0150_dd_bootstrap.once.sql, 0410_user_bookmarks.jsonc)
        expect(validateData({ if: [{ in: [{ var: 'format' }, ['reference', 'parent']] }, 'required', 'hidden'] }, ruleSchema).valid).toBe(true);
        expect(validateData({ '==': [{ var: 'user_id' }, { var: '$user_id' }] }, ruleSchema).valid).toBe(true);
        expect(validateData({ if: [{ value_changed: 'origin' }, { '==': [{ var: '$old' }, null] }, true] }, ruleSchema).valid).toBe(true);
        expect(validateData([{ var: 'a' }, { var: 'b' }], ruleSchema).valid).toBe(true);
        expect(validateData(true, ruleSchema).valid).toBe(true);
      });

      it('should accept JSON text, as an editor hands it back', () => {
        expect(validateData('{"==": [{"var": "status"}, "open"]}', ruleSchema).valid).toBe(true);
        expect(validateData('true', ruleSchema).valid).toBe(true);
      });

      it('should treat {}, "" and a missing value as "no rule"', () => {
        expect(validateData({}, ruleSchema).valid).toBe(true);
        expect(validateData({ rule: {} }, formSchema()).valid).toBe(true);
        expect(validateData({ rule: '' }, formSchema()).valid).toBe(true);
        expect(validateData({}, formSchema()).valid).toBe(true);
      });

      it('should accept every Semantius operator with valid arguments', () => {
        const rules = [
          { let: ['total', { '+': [{ var: 'a' }, { var: 'b' }] }, { '>': [{ var: 'total' }, 10] }] },
          { set_record: ['order', 'orders', { var: 'order_id' }, { '==': [{ var: 'order.status' }, 'open'] }] },
          { has_permission: 'orders:approve' },
          { require_permission: ['orders:approve'] },
          { concat: ['Order #', { var: 'id' }] },
          { is_match: [{ var: 'email' }, '^[^@]+@[^@]+$'] },
          { throw_error: 'Order is already shipped' },
          { throw_error: ['Order ${id} is already shipped', '99017', ['id', { var: 'id' }]] },
          { throw_error: ['Order is already shipped', 99017] },
          { is_raci_actor: ['orders', 'approved', 'accountable'] },
          { has_consultation: ['orders', 'approved', { var: 'id' }] },
          { date_add: [{ var: 'term_end' }, -30, 'day'] },
          { date_add: [{ var: 'term_end' }, 'P1DT2H'] },
          { date_add: [{ var: 'term_end' }, { var: 'grace' }] },
          { date_add: [{ var: 'term_end' }, 1, { var: 'unit' }] },
          { date_diff: [{ var: 'term_end' }, { var: '$today' }, 'month'] },
          { date_part: [{ var: 'term_end' }, 'iso_year'] },
          { date_trunc: [{ var: 'term_end' }, 'quarter'] },
          { to_date: [{ var: 'reviewed_at' }] },
          { to_date: { var: 'reviewed_at' } },
          { date_format: [{ var: 'term_end' }, 'Dy, DD Mon YYYY'] },
          { date_format: [{ var: 'term_end' }, { var: 'pattern' }] },
          { '<': [1, { var: 'qty' }, 10] },
          { reduce: [{ var: 'lines' }, { '+': [{ var: 'current.qty' }, { var: 'accumulator' }] }, 0] },
          { missing_some: [1, ['email', 'phone']] }
        ];
        for (const rule of rules) {
          expect(messages(rule)).toEqual([]);
        }
      });

      it('should accept every standard operator with valid arguments', () => {
        const rules = [
          { missing: ['email', 'phone'] },
          { '?:': [{ var: 'active' }, 'yes', 'no'] },
          { '===': [{ var: 'qty' }, 0] },
          { '!=': [{ var: 'status' }, 'closed'] },
          { '!==': [{ var: 'status' }, null] },
          { '!!': [{ var: 'tags' }] },
          { or: [{ var: 'a' }, { var: 'b' }] },
          { '<=': [0, { var: 'qty' }, 10] },
          { max: [{ var: 'a' }, { var: 'b' }] },
          { min: [1, 2, 3] },
          { '-': [{ var: 'total' }, { var: 'discount' }] },
          { '-': { var: 'qty' } },
          { '/': [{ var: 'total' }, 2] },
          { '%': [{ var: 'qty' }, 2] },
          { all: [{ var: 'lines' }, { '>': [{ var: 'qty' }, 0] }] },
          { none: [{ var: 'lines' }, { '==': [{ var: 'qty' }, 0] }] },
          { merge: [[1, 2], [3]] },
          { cat: ['Order #', { var: 'id' }] },
          { substr: [{ var: 'code' }, 0, 3] },
          { log: { var: 'qty' } }
        ];
        for (const rule of rules) {
          expect(messages(rule)).toEqual([]);
        }
      });

      it('should accept computed_fields entries', () => {
        const entries = [{ name: 'total', jsonlogic: { '*': [{ var: 'qty' }, { var: 'price' }] }, description: 'Line total' }];
        expect(validateData(entries, ruleSchema).valid).toBe(true);
      });

      it('should accept validation_rules entries, including platform rules', () => {
        const entries = [
          { code: '99001', message: 'qty must be positive', jsonlogic: { '>': [{ var: 'qty' }, 0] } },
          { code: '90203', message: 'roles.origin is set on INSERT and cannot be changed', source_module: 'platform', jsonlogic: { if: [{ value_changed: 'origin' }, { '==': [{ var: '$old' }, null] }, true] } }
        ];
        expect(validateData(entries, ruleSchema).valid).toBe(true);
      });

      it('should accept variables bound by let', () => {
        expect(messages({ let: ['$limit', 10, { '<': [{ var: 'qty' }, { var: '$limit' }] }] })).toEqual([]);
      });

      it('should accept item fields and names bound inside array operations', () => {
        expect(messages({ filter: [{ var: 'lines' }, { '>': [{ var: 'qty' }, 0] }] })).toEqual([]);
        expect(messages({ map: [{ var: 'lines' }, { let: ['total', { '*': [{ var: 'qty' }, { var: 'price' }] }, { var: 'total' }] }] })).toEqual([]);
        // Only argument 1 is evaluated per item; the array and reduce's initial value see the record
        expect(messages({ reduce: [{ var: 'lines' }, { '+': [{ var: 'current.qty' }, { var: 'accumulator' }] }, { var: '$user_id' }] })).toEqual([]);
      });

      it('should accept format jsonlogic without a type (every JSON type is inferred)', () => {
        expect(validateData({ '==': [1, 1] }, { format: 'jsonlogic' }).valid).toBe(true);
        expect(validateData('{"==": [1, 1]}', { format: 'jsonlogic' }).valid).toBe(true);
      });
    });

    describe('invalid rules', () => {
      it('should reject invalid JSON text, explaining why', () => {
        const [message, ...rest] = messages('{"==": [1, }');
        expect(message).toMatch(/^must be valid JSON: .+/);
        expect(rest).toEqual([]);
      });

      it('should reject values that are not JSON', () => {
        expect(messages({ '==': [{ var: 'qty' }, NaN] })).toEqual(['NaN is not valid JSON at /==/1']);
      });

      it('should reject $ variables and outer let names inside array operations, as the backend does not provide them there', () => {
        expect(messages({ some: [{ var: 'lines' }, { '==': [{ var: 'owner_id' }, { var: '$user_id' }] }] })).toEqual([
          'variable "$user_id" is not available inside "some" logic, which is evaluated against each array item at /some/1/==/1/var'
        ]);
        expect(messages({ let: ['limit', 10, { filter: [{ var: 'lines' }, { '>': [{ var: 'qty' }, { var: 'limit' }] }] }] })).toEqual([
          '"limit" is bound outside "filter" and is not available inside its logic, which is evaluated against each array item at /let/2/filter/1/>/1/var'
        ]);
        expect(messages({ reduce: [{ var: 'lines' }, { '+': [{ var: 'accumulator' }, { var: '$old.qty' }] }, 0] })).toEqual([
          'variable "$old" is not available inside "reduce" logic, which is evaluated against {current, accumulator} at /reduce/1/+/1/var'
        ]);
      });

      it('should reject an unknown operator and suggest the closest one', () => {
        expect(messages({ '=': [{ var: 'status' }, 'open'] })).toEqual(['unknown operator "=" (did you mean "=="?)']);
        expect(messages({ if: [{ value_changd: 'origin' }, true, false] })).toEqual([
          'unknown operator "value_changd" (did you mean "value_changed"?) at /if/0'
        ]);
      });

      it('should reject an object with more than one key', () => {
        const [message] = messages({ '==': [{ var: 'qty' }, 0], and: [true] });
        expect(message).toContain('object has 2 keys ("==", "and")');
        expect(message).toContain('always truthy');
      });

      it('should reject a wrong number of arguments', () => {
        expect(messages({ '==': [1] })).toEqual(['"==" expects 2 arguments, got 1 at /==']);
        // Legal, but the backend ignores the third argument: >= is not "between"
        expect(messages({ '>=': [1, { var: 'qty' }, 10] })).toEqual(['">=" expects 2 arguments, got 3 at />=']);
        expect(messages({ and: [] })).toEqual(['"and" expects at least 1 argument, got 0 at /and']);
      });

      it('should reject a wrong number of arguments for every standard operator with a limit', () => {
        const cases: Array<[object, string]> = [
          [{ '?:': [] }, '"?:" expects at least 1 argument, got 0 at /?:'],
          [{ or: [] }, '"or" expects at least 1 argument, got 0 at /or'],
          [{ max: [] }, '"max" expects at least 1 argument, got 0 at /max'],
          [{ min: [] }, '"min" expects at least 1 argument, got 0 at /min'],
          [{ '===': [1] }, '"===" expects 2 arguments, got 1 at /==='],
          [{ '!=': [1] }, '"!=" expects 2 arguments, got 1 at /!='],
          [{ '!==': [1] }, '"!==" expects 2 arguments, got 1 at /!=='],
          [{ '/': [1] }, '"/" expects 2 arguments, got 1 at /~1'],
          [{ '%': [1] }, '"%" expects 2 arguments, got 1 at /%'],
          [{ all: [{ var: 'lines' }] }, '"all" expects 2 arguments, got 1 at /all'],
          [{ none: [{ var: 'lines' }] }, '"none" expects 2 arguments, got 1 at /none'],
          [{ '!!': [1, 2] }, '"!!" expects 1 argument, got 2 at /!!'],
          [{ log: [1, 2] }, '"log" expects 1 argument, got 2 at /log'],
          [{ '-': [1, 2, 3] }, '"-" expects 1 to 2 arguments, got 3 at /-'],
          [{ '<=': [1] }, '"<=" expects 2 to 3 arguments, got 1 at /<='],
          [{ '<=': [1, 2, 3, 4] }, '"<=" expects 2 to 3 arguments, got 4 at /<='],
          [{ substr: ['abc'] }, '"substr" expects 2 to 3 arguments, got 1 at /substr'],
          [{ substr: ['abc', 0, 1, 2] }, '"substr" expects 2 to 3 arguments, got 4 at /substr']
        ];
        for (const [rule, message] of cases) {
          expect(messages(rule)).toEqual([message]);
        }
      });

      it('should reject an unknown $ variable', () => {
        expect(messages({ '==': [{ var: '$user' }, 1] })).toEqual([
          'unknown variable "$user" (available: "$today", "$now", "$user_id", "$role_ids", "$old", "$mode") at /==/0/var'
        ]);
      });

      it('should reject a let or set_record name that is not a literal string', () => {
        expect(messages({ let: [{ var: 'name' }, 1, true] })).toEqual([
          'must be a non-empty variable name (it is not evaluated) at /let/0'
        ]);
        expect(messages({ set_record: ['order', 42, { var: 'id' }, true] })).toEqual([
          'must be an entity name (it is not evaluated) at /set_record/1'
        ]);
      });

      it('should reject invalid throw_error arguments', () => {
        expect(messages({ throw_error: ['msg', '42501'] })).toEqual(['must be a class 99 error code (99000-99999) at /throw_error/1']);
        expect(messages({ throw_error: ['msg', '99001', ['id']] })).toEqual([
          'must contain name, value pairs (an even number of items) at /throw_error/2'
        ]);
        expect(messages({ throw_error: ['msg', '99001', ['entity', 'orders']] })).toEqual([
          '"entity" is a reserved parameter name at /throw_error/2/0'
        ]);
        expect(messages({ throw_error: ['msg', '99017', ['rows', [1, 2]]] })).toEqual([
          'parameter value must be a scalar at /throw_error/2/1'
        ]);
      });

      it('should reject literal arguments of the wrong type', () => {
        expect(messages({ is_raci_actor: ['orders', 'approved', 'owner'] })).toEqual([
          'must be one of "responsible", "accountable", "consulted", "informed" at /is_raci_actor/2'
        ]);
        expect(messages({ has_permission: '' })).toEqual(['must be a permission name at /has_permission']);
        expect(messages({ var: true })).toEqual(['must be a string path, a number or null at /var']);
      });

      it('should reject date operators called with the wrong number of arguments', () => {
        expect(messages({ date_add: ['2026-01-01'] })).toEqual(['"date_add" expects 2 to 3 arguments, got 1 at /date_add']);
        expect(messages({ date_diff: ['2026-01-02', '2026-01-01'] })).toEqual(['"date_diff" expects 3 arguments, got 2 at /date_diff']);
        expect(messages({ date_part: ['2026-01-01'] })).toEqual(['"date_part" expects 2 arguments, got 1 at /date_part']);
        expect(messages({ date_trunc: ['2026-01-01'] })).toEqual(['"date_trunc" expects 2 arguments, got 1 at /date_trunc']);
        expect(messages({ to_date: ['2026-01-01', 'x'] })).toEqual(['"to_date" expects 1 argument, got 2 at /to_date']);
        expect(messages({ date_format: ['2026-01-01'] })).toEqual(['"date_format" expects 2 arguments, got 1 at /date_format']);
      });

      it('should reject unknown literal date units, parts and patterns', () => {
        const units = 'must be one of "year", "quarter", "month", "week", "day", "hour", "minute", "second"';
        expect(messages({ date_add: ['2026-01-01', 1, 'fortnight'] })).toEqual([`${units} at /date_add/2`]);
        expect(messages({ date_diff: ['2026-01-02', '2026-01-01', 'days'] })).toEqual([`${units} at /date_diff/2`]);
        expect(messages({ date_trunc: ['2026-01-01', 'century'] })).toEqual([`${units} at /date_trunc/1`]);
        expect(messages({ date_part: ['2026-01-01', 'century'] })).toEqual([
          'must be one of "year", "iso_year", "quarter", "month", "week", "day", "weekday", "day_of_year", "hour", "minute", "second", "epoch" at /date_part/1'
        ]);
        expect(messages({ date_format: ['2026-01-01', 'TMMon'] })).toEqual([
          'must be a pattern of "YYYY", "Month", "HH24", "Mon", "Day", "YY", "MM", "DD", "Dy", "MI", "SS", "Q" and separators at /date_format/1'
        ]);
      });

      it.each(['P', 'PT', 'P1DT', '1 day', '-P1D', 'P1.5D'])('should reject the duration %s when no unit follows', (duration) => {
        expect(messages({ date_add: ['2026-01-01', duration] })).toEqual([
          'must be an ISO 8601 duration, as no unit follows at /date_add/1'
        ]);
      });

      it('should reject a number when no unit follows', () => {
        expect(messages({ date_add: ['2026-01-01', 30] })).toEqual(['must be an ISO 8601 duration, as no unit follows at /date_add/1']);
      });

      it('should reject invalid computed_fields entries', () => {
        expect(messages([{ jsonlogic: { var: 'a' } }])).toEqual(['must be a non-empty string at /0/name']);
        expect(messages([{ name: 'total', jsonlogic: { '+': [{ var: 'a' }, { vra: 'b' }] } }])).toEqual([
          'unknown operator "vra" (did you mean "var"?) at /0/jsonlogic/+/1'
        ]);
      });

      it('should require jsonlogic in every entry', () => {
        expect(messages([{ name: 'a', jsonlogic: true }, { name: 'b' }])).toEqual(['is required at /1/jsonlogic']);
        expect(messages([{ code: '99001', message: 'm', jsonlogic: true }, { code: '99002', message: 'm' }])).toEqual([
          'is required at /1/jsonlogic'
        ]);
      });

      it('should check an array as a rule when no entry has jsonlogic (entries are recognised by that key)', () => {
        // Current behaviour: {"name": "total"} is read as an operation named "name"
        expect(messages([{ name: 'total' }])).toEqual(['unknown operator "name" (did you mean "none"?) at /0']);
      });

      it('should reject invalid validation_rules entries', () => {
        expect(messages([{ code: 'must_be_positive', message: 'm', jsonlogic: true }])).toEqual([
          'must be a class 99 error code (99000-99999) at /0/code'
        ]);
        expect(messages([{ code: '99001', message: 'm', source_module: 'platform', jsonlogic: true }])).toEqual([
          'must be a class 90 error code (90000-90999) for a platform rule at /0/code'
        ]);
        expect(messages([{ name: 'x', jsonlogic: true }, { code: '99001', jsonlogic: true }])).toEqual([
          'must be a class 99 error code (99000-99999) at /0/code',
          'must be a string at /0/message',
          'must be a string at /1/message'
        ]);
      });

      it('should report every problem in a rule', () => {
        expect(messages({ and: [{ '=': [1, 1] }, { '!': [] }] })).toEqual([
          'unknown operator "=" (did you mean "=="?) at /and/0',
          '"!" expects 1 argument, got 0 at /and/1/!'
        ]);
      });
    });

    describe('in an object schema', () => {
      it('should report errors as format errors on the property', () => {
        const result = validateData({ rule: { '=': [1, 1] } }, formSchema());
        expect(result.valid).toBe(false);
        expect(result.errors).toHaveLength(1);
        expect(result.errors?.[0]).toMatchObject({
          keyword: 'format',
          instancePath: '/rule',
          params: { format: 'jsonlogic', path: '' },
          message: 'unknown operator "=" (did you mean "=="?)'
        });
      });

      it('should validate a present value on readonly fields, like other formats', () => {
        expect(validateData({ rule: { '=': [1, 1] } }, formSchema('readonly')).valid).toBe(false);
        expect(validateData({ rule: '' }, formSchema('readonly')).valid).toBe(true);
      });

      it('should still require a value when inputMode is required', () => {
        expect(validateData({ rule: '' }, formSchema('required')).valid).toBe(false);
        expect(validateData({ rule: { var: 'a' } }, formSchema('required')).valid).toBe(true);
      });
    });
  });

  describe('Format: reference', () => {
    it('should validate integer values', () => {
      const schema = { type: 'number', format: 'reference' };
      
      expect(validateData(1, schema).valid).toBe(true);
      expect(validateData(0, schema).valid).toBe(true);
      expect(validateData(-5, schema).valid).toBe(true);
      expect(validateData(999999, schema).valid).toBe(true);
    });

    it('should reject non-integer numbers', () => {
      const schema = { type: 'number', format: 'reference' };
      
      expect(validateData(1.5, schema).valid).toBe(false);
      expect(validateData(0.1, schema).valid).toBe(false);
      expect(validateData(3.14159, schema).valid).toBe(false);
    });

    it('should reject non-number values', () => {
      const schema = { type: 'number', format: 'reference' };
      
      expect(validateData('123', schema).valid).toBe(false);
      expect(validateData('1', schema).valid).toBe(false);
      expect(validateData(null, schema).valid).toBe(false);
      expect(validateData(undefined, schema).valid).toBe(false);
      expect(validateData(true, schema).valid).toBe(false);
    });

    it('should work with inputMode required', () => {
      const schema = {
        type: 'object',
        properties: {
          userId: { type: 'number', format: 'reference', inputMode: 'required' }
        }
      };
      
      expect(validateData({ userId: 1 }, schema).valid).toBe(true);
      expect(validateData({ userId: 0 }, schema).valid).toBe(true);
      expect(validateData({ userId: null }, schema).valid).toBe(false);
      expect(validateData({}, schema).valid).toBe(false);
    });
  });

  // The key of a referenced entity is an integer, or a text, uuid or typeid string
  describe.each(['reference', 'parent'])('Format: %s with integer and string keys', (format) => {
    const fieldWith = (props: Record<string, unknown>) => ({
      type: 'object',
      properties: { owner: { format, ...props } }
    });

    it.each([42, 0, -5, 'tkt_01h2x', '9f1c2e4a-1b2c-4d5e-8f90-123456789abc', 'admin', '123', 'a:b'])(
      'should accept %j without a type',
      (value) => {
        expect(validateData(value, { format }).valid).toBe(true);
      }
    );

    // Without a type the inferred type ["integer", "string"] rejects 1.5; type number lets it
    // through to the key check
    it('should reject a non-integer number as a type error, or as a format error with type number', () => {
      expect(validateData(1.5, { format }).errors?.[0]?.keyword).toBe('type');

      const result = validateData(1.5, { type: 'number', format });
      expect(result.valid).toBe(false);
      expect(result.errors).toHaveLength(1);
      expect(result.errors?.[0]).toMatchObject({ keyword: 'format', message: `must match format "${format}"` });
    });

    it.each([
      ['', 'is empty'],
      [' ', 'is whitespace'],
      ['tkt 01', 'has whitespace'],
      ['tkt_01\n', 'ends with a newline']
    ])('should reject %j, which %s', (value, _reason) => {
      const result = validateData(value, { format });
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]).toMatchObject({ keyword: 'format', message: `must match format "${format}"`, params: { format } });
    });

    it.each([true, null, { id: 1 }, [1]])('should reject %j, which is not an integer or a string', (value) => {
      const result = validateData(value, { format });
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.keyword).toBe('type');
    });

    it('should accept only string keys with type string', () => {
      expect(validateData('tkt_01h2x', { type: 'string', format }).valid).toBe(true);
      expect(validateData(42, { type: 'string', format }).valid).toBe(false);
      expect(validateData('tkt 01', { type: 'string', format }).valid).toBe(false);
    });

    it('should accept only integer keys with type integer', () => {
      expect(validateData(42, { type: 'integer', format }).valid).toBe(true);
      expect(validateData('42', { type: 'integer', format }).valid).toBe(false);
    });

    it('should report one format error for a malformed key in a nested property', () => {
      const result = validateData({ owner: 'tkt 01' }, fieldWith({}));
      expect(result.errors).toHaveLength(1);
      expect(result.errors?.[0]).toMatchObject({ keyword: 'format', instancePath: '/owner', params: { format } });
    });

    it('should reject an empty, missing or null key when required', () => {
      const required = fieldWith({ inputMode: 'required' });
      for (const data of [{ owner: '' }, {}, { owner: null }]) {
        const result = validateData(data, required);
        expect(result.valid).toBe(false);
        expect(result.errors?.some((e) => e.keyword === 'inputMode')).toBe(true);
      }
    });

    it('should report only "must not be empty" for an empty required key', () => {
      const result = validateData({ owner: '' }, fieldWith({ inputMode: 'required' }));
      expect(result.errors).toHaveLength(1);
      expect(result.errors?.[0]).toMatchObject({ keyword: 'inputMode', message: 'must not be empty', instancePath: '/owner' });
    });

    it('should accept integer and string keys and reject a malformed one when required', () => {
      expect(validateData({ owner: 42 }, fieldWith({ inputMode: 'required' })).valid).toBe(true);
      expect(validateData({ owner: 'tkt_01h2x' }, fieldWith({ inputMode: 'required' })).valid).toBe(true);

      const result = validateData({ owner: 'tkt 01' }, fieldWith({ inputMode: 'required' }));
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.keyword).toBe('format');
    });

    it('should accept an empty key and reject a malformed one when not required', () => {
      expect(validateData({ owner: '' }, fieldWith({})).valid).toBe(true);
      expect(validateData({ owner: '' }, fieldWith({ inputMode: 'default' })).valid).toBe(true);

      const result = validateData({ owner: 'tkt 01' }, fieldWith({}));
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.keyword).toBe('format');
    });

    it.each(['readonly', 'disabled', 'hidden'])('should accept an empty key and reject a malformed one when %s', (inputMode) => {
      expect(validateData({ owner: '' }, fieldWith({ inputMode })).valid).toBe(true);
      expect(validateData({ owner: 'tkt_01h2x' }, fieldWith({ inputMode })).valid).toBe(true);

      const result = validateData({ owner: 'tkt 01' }, fieldWith({ inputMode }));
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.keyword).toBe('format');
    });
  });

  describe('Format: multi-reference', () => {
    const format = 'multi-reference';
    const fieldWith = (props: Record<string, unknown>) => ({
      type: 'object',
      properties: { members: { format, ...props } }
    });

    it.each([
      [[]],
      [[42]],
      [[1, 2, 3]],
      [[0, -5]],
      [['tkt_01h2x', 'tkt_01h2y']],
      [['9f1c2e4a-1b2c-4d5e-8f90-123456789abc']],
      [['123', '1234']]
    ])('should accept %j', (value) => {
      expect(validateData(value, { format }).valid).toBe(true);
      expect(validateData(value, { type: 'array', format }).valid).toBe(true);
    });

    it.each([
      [[1, 'a'], '/1', 'must be an integer like the first key; integer and string keys must not be mixed'],
      [['a', 1], '/1', 'must be a string like the first key; integer and string keys must not be mixed'],
      [[1, '1'], '/1', 'must be an integer like the first key; integer and string keys must not be mixed'],
      [[1, 2, 1], '/2', 'repeats the key 1'],
      [['a', 'b', 'a'], '/2', 'repeats the key "a"'],
      [[1.5], '/0', 'must be an integer or a non-empty string without whitespace'],
      [[''], '/0', 'must be an integer or a non-empty string without whitespace'],
      [['tkt 01'], '/0', 'must be an integer or a non-empty string without whitespace'],
      [[true], '/0', 'must be an integer or a non-empty string without whitespace'],
      [[null], '/0', 'must be an integer or a non-empty string without whitespace'],
      [[{ id: 1 }], '/0', 'must be an integer or a non-empty string without whitespace'],
      [[[1]], '/0', 'must be an integer or a non-empty string without whitespace']
    ])('should reject %j at %s', (value, path, message) => {
      const result = validateData(value, { format });
      expect(result.valid).toBe(false);
      expect(result.errors).toHaveLength(1);
      expect(result.errors?.[0]).toMatchObject({ keyword: 'format', message: `${message} at ${path}`, params: { format, path } });
    });

    it('should report every offending item', () => {
      const result = validateData([1, 'a', 1, 1.5, 2], { format });
      expect(result.errors?.map((e) => e.params.path)).toEqual(['/1', '/2', '/3']);
    });

    it('should take the key type from the first valid key', () => {
      const result = validateData([1.5, 'a', 2], { format });
      expect(result.errors?.map((e) => e.params.path)).toEqual(['/0', '/2']);
    });

    it.each([42, 'tkt_01h2x', { id: 1 }, true, null])('should reject %j, which is not an array', (value) => {
      const result = validateData(value, { format });
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.keyword).toBe('type');
    });

    it('should apply a declared item type on top of the key rule', () => {
      const integers = { format, items: { type: 'integer' } };
      expect(validateData([1, 2], integers).valid).toBe(true);
      expect(validateData(['a'], integers).valid).toBe(false);

      const uuids = { format, items: { type: 'string', format: 'uuid' } };
      expect(validateData(['9f1c2e4a-1b2c-4d5e-8f90-123456789abc'], uuids).valid).toBe(true);
      expect(validateData(['tkt_01h2x'], uuids).valid).toBe(false);
    });

    it('should report errors at the property path in a nested property', () => {
      const result = validateData({ members: [1, 'a'] }, fieldWith({}));
      expect(result.errors).toHaveLength(1);
      expect(result.errors?.[0]).toMatchObject({ keyword: 'format', instancePath: '/members', params: { format, path: '/1' } });
    });

    it('should reject an empty, missing or null value when required', () => {
      const required = fieldWith({ inputMode: 'required' });
      for (const data of [{ members: [] }, {}, { members: null }]) {
        const result = validateData(data, required);
        expect(result.valid).toBe(false);
        expect(result.errors?.some((e) => e.keyword === 'inputMode')).toBe(true);
      }
    });

    it('should report only "must not be empty" for an empty required value', () => {
      const result = validateData({ members: [] }, fieldWith({ inputMode: 'required' }));
      expect(result.errors).toHaveLength(1);
      expect(result.errors?.[0]).toMatchObject({ keyword: 'inputMode', message: 'must not be empty', instancePath: '/members' });
    });

    it('should accept keys and reject malformed ones when required', () => {
      expect(validateData({ members: [1, 2] }, fieldWith({ inputMode: 'required' })).valid).toBe(true);

      const result = validateData({ members: [1, 'a'] }, fieldWith({ inputMode: 'required' }));
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.keyword).toBe('format');
    });

    it('should accept an empty or missing value and reject a malformed one when not required', () => {
      expect(validateData({ members: [] }, fieldWith({})).valid).toBe(true);
      expect(validateData({}, fieldWith({})).valid).toBe(true);
      expect(validateData({ members: [] }, fieldWith({ inputMode: 'default' })).valid).toBe(true);

      const result = validateData({ members: [1, 1] }, fieldWith({}));
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.keyword).toBe('format');
    });

    it('should reject an empty string, which is not an array, when not required', () => {
      const result = validateData({ members: '' }, fieldWith({}));
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.keyword).toBe('type');
    });

    it.each(['readonly', 'disabled', 'hidden'])('should accept an empty value and reject a malformed one when %s', (inputMode) => {
      expect(validateData({ members: [] }, fieldWith({ inputMode })).valid).toBe(true);
      expect(validateData({ members: ['tkt_01h2x'] }, fieldWith({ inputMode })).valid).toBe(true);

      const result = validateData({ members: ['a', 'a'] }, fieldWith({ inputMode }));
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.keyword).toBe('format');
    });
  });

  describe('Format: reference-polymorph', () => {
    const format = 'reference-polymorph';
    const fieldWith = (props: Record<string, unknown>) => ({
      type: 'object',
      properties: { target: { format, ...props } }
    });

    it.each([
      'users:42',
      'users:0',
      'tickets:tkt_01h2x',
      'orders:9f1c2e4a-1b2c-4d5e-8f90-123456789abc',
      'order_lines2:Ab-9',
      '_internal:1',
      'context:1',
      'ext_logs:1'
    ])('should accept %j', (value) => {
      expect(validateData(value, { format }).valid).toBe(true);
    });

    it('should take everything after the first colon as the key', () => {
      expect(validateData('users:a:b', { format }).valid).toBe(true);
    });

    it.each([
      ['users', 'has no colon'],
      ['42', 'has no table'],
      [':42', 'has an empty table'],
      ['users:', 'has an empty key'],
      ['Users:1', 'has an uppercase table name'],
      ['1users:1', 'has a table name starting with a digit'],
      ['user-roles:1', 'has a hyphen in the table name'],
      ['müller:1', 'has a non-ASCII table name'],
      ['users :1', 'has whitespace before the colon'],
      ['users: 1', 'has whitespace after the colon'],
      ['users:1 2', 'has whitespace in the key'],
      ['users:1\n', 'ends with a newline'],
      ['customer_ext:1', 'names a reserved _ext table']
    ])('should reject %j, which %s', (value) => {
      const result = validateData(value, { format });
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]).toMatchObject({ keyword: 'format', message: 'must match format "reference-polymorph"' });
    });

    it.each([42, true, null, { table: 'users', id: 42 }, ['users', 42]])('should reject %j, which is not a string', (value) => {
      const result = validateData(value, { format });
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.keyword).toBe('type');
    });

    it('should validate the same with an explicit type string', () => {
      expect(validateData('users:42', { type: 'string', format }).valid).toBe(true);
      expect(validateData('users', { type: 'string', format }).valid).toBe(false);
    });

    it('should reject an empty, missing or null value when required', () => {
      const required = fieldWith({ inputMode: 'required' });
      for (const data of [{ target: '' }, {}, { target: null }]) {
        const result = validateData(data, required);
        expect(result.valid).toBe(false);
        expect(result.errors?.some((e) => e.keyword === 'inputMode')).toBe(true);
      }
    });

    it('should report only "must not be empty" for an empty required value', () => {
      const result = validateData({ target: '' }, fieldWith({ inputMode: 'required' }));
      expect(result.errors).toHaveLength(1);
      expect(result.errors?.[0]).toMatchObject({ keyword: 'inputMode', message: 'must not be empty', instancePath: '/target' });
    });

    it('should accept a valid value and reject a malformed one when required', () => {
      expect(validateData({ target: 'users:42' }, fieldWith({ inputMode: 'required' })).valid).toBe(true);

      const result = validateData({ target: 'users' }, fieldWith({ inputMode: 'required' }));
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.keyword).toBe('format');
    });

    it('should accept an empty value and reject a malformed one when not required', () => {
      expect(validateData({ target: '' }, fieldWith({})).valid).toBe(true);
      expect(validateData({ target: '' }, fieldWith({ inputMode: 'default' })).valid).toBe(true);

      const result = validateData({ target: 'users:' }, fieldWith({}));
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.keyword).toBe('format');
    });

    it.each(['readonly', 'disabled', 'hidden'])('should accept an empty value and reject a malformed one when %s', (inputMode) => {
      expect(validateData({ target: '' }, fieldWith({ inputMode })).valid).toBe(true);
      expect(validateData({ target: 'users:42' }, fieldWith({ inputMode })).valid).toBe(true);

      const result = validateData({ target: 'Users:42' }, fieldWith({ inputMode }));
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.keyword).toBe('format');
    });
  });

  describe('Format: rating', () => {
    const ratingWith = (props: Record<string, unknown>) => ({
      type: 'object',
      properties: { rating: { format: 'rating', ...props } }
    });

    it.each([0, 1, 2, 3, 4, 5])('should accept %s', (value) => {
      expect(validateData(value, { format: 'rating' }).valid).toBe(true);
    });

    it.each([-1, 6])('should reject %s', (value) => {
      const result = validateData(value, { format: 'rating' });
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.keyword).toBe('format');
    });

    it.each([2.5, '3', true, null])('should reject %j, which is not an integer', (value) => {
      const result = validateData(value, { format: 'rating' });
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.keyword).toBe('type');
    });

    it('should reject 0 when the rating is required', () => {
      const result = validateData({ rating: 0 }, ratingWith({ inputMode: 'required' }));
      expect(result.valid).toBe(false);
      expect(result.errors).toHaveLength(1);
      expect(result.errors?.[0]).toMatchObject({ keyword: 'inputMode', message: 'must not be 0', instancePath: '/rating' });
    });

    it('should reject a missing or null rating when the rating is required', () => {
      expect(validateData({}, ratingWith({ inputMode: 'required' })).valid).toBe(false);
      expect(validateData({ rating: null }, ratingWith({ inputMode: 'required' })).valid).toBe(false);
    });

    it.each([1, 5])('should accept %s when the rating is required', (value) => {
      expect(validateData({ rating: value }, ratingWith({ inputMode: 'required' })).valid).toBe(true);
    });

    it('should reject a required rating out of range by format', () => {
      const result = validateData({ rating: 6 }, ratingWith({ inputMode: 'required' }));
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.keyword).toBe('format');
    });

    it('should accept 0 when the rating is not required', () => {
      expect(validateData({ rating: 0 }, ratingWith({})).valid).toBe(true);
      expect(validateData({ rating: 0 }, ratingWith({ inputMode: 'default' })).valid).toBe(true);
    });

    it.each(['readonly', 'disabled', 'hidden'])('should accept 0 and reject 7 when the rating is %s', (inputMode) => {
      expect(validateData({ rating: 0 }, ratingWith({ inputMode })).valid).toBe(true);

      const result = validateData({ rating: 7 }, ratingWith({ inputMode }));
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.keyword).toBe('format');
    });

    it('should not apply the rule to 0 in other integer formats', () => {
      const schema = { type: 'object', properties: { count: { format: 'int32', inputMode: 'required' } } };
      expect(validateData({ count: 0 }, schema).valid).toBe(true);
    });
  });

  describe.each(['color', 'icon'])('Format: %s', (format) => {
    const fieldWith = (props: Record<string, unknown>) => ({
      type: 'object',
      properties: { field: { format, ...props } }
    });

    it.each(['#ff0000', 'red', 'circle-pause', '/icons/a.svg', 'https://example.com/a.svg'])('should accept any string (%s)', (value) => {
      expect(validateData(value, { format }).valid).toBe(true);
    });

    it.each([1, true, { name: 'red' }])('should reject %j, which is not a string', (value) => {
      const result = validateData(value, { format });
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.keyword).toBe('type');
    });

    it('should reject an empty, missing or null value when required', () => {
      const required = fieldWith({ inputMode: 'required' });
      for (const data of [{ field: '' }, {}, { field: null }]) {
        const result = validateData(data, required);
        expect(result.valid).toBe(false);
        expect(result.errors?.some((e) => e.keyword === 'inputMode')).toBe(true);
      }
    });

    it('should accept a non-empty value when required', () => {
      expect(validateData({ field: 'red' }, fieldWith({ inputMode: 'required' })).valid).toBe(true);
    });

    it('should accept an empty value when not required', () => {
      expect(validateData({ field: '' }, fieldWith({})).valid).toBe(true);
    });

    it.each(['readonly', 'disabled', 'hidden'])('should accept an empty value when %s', (inputMode) => {
      expect(validateData({ field: '' }, fieldWith({ inputMode })).valid).toBe(true);
    });
  });

  describe('Format: enum', () => {
    it('should validate values against the enum list', () => {
      const schema = { type: 'string', format: 'enum', enum: ['active', 'inactive'] };

      expect(validateData('active', schema).valid).toBe(true);
      expect(validateData('archived', schema).valid).toBe(false);
    });

    it('should infer type string when no type is given', () => {
      const schema = { format: 'enum', enum: ['active', 'inactive'] };

      expect(validateData('inactive', schema).valid).toBe(true);
      expect(validateData(1, schema).valid).toBe(false);
    });

    it('should work in an object schema with inputMode', () => {
      const schema = {
        type: 'object',
        properties: {
          status: { type: 'string', format: 'enum', enum: ['active', 'inactive'] },
          stage: { type: 'string', format: 'enum', enum: ['draft', 'done'], inputMode: 'required' }
        }
      };

      expect(validateData({ status: 'active', stage: 'draft' }, schema).valid).toBe(true);
      expect(validateData({ status: '', stage: 'done' }, schema).valid).toBe(true);
      expect(validateData({ status: 'active', stage: '' }, schema).valid).toBe(false);
      expect(validateData({ status: 'archived', stage: 'draft' }, schema).valid).toBe(false);
    });
  });

  describe('Enum entries with labels', () => {
    const raci = [
      { value: 'responsible', label: 'Responsible (R)' },
      { value: 'accountable', label: 'Accountable (A)' },
      { value: 'consulted', label: 'Consulted (C)' },
      { value: 'informed', label: 'Informed (I)' },
      'something'
    ];
    const schemaWith = (props: Record<string, unknown>) => ({
      type: 'object',
      properties: { raci: { format: 'enum', enum: raci, ...props } }
    });

    it('should accept the value of a {value, label} entry', () => {
      expect(validateData({ raci: 'responsible' }, schemaWith({})).valid).toBe(true);
      expect(validateData({ raci: 'informed' }, schemaWith({})).valid).toBe(true);
    });

    it('should accept a plain value next to {value, label} entries', () => {
      expect(validateData({ raci: 'something' }, schemaWith({})).valid).toBe(true);
    });

    it('should reject the label', () => {
      const result = validateData({ raci: 'Responsible (R)' }, schemaWith({}));
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.keyword).toBe('enum');
      expect(result.errors?.[0]?.instancePath).toBe('/raci');
    });

    it('should reject the {value, label} object itself', () => {
      const result = validateData({ raci: { value: 'responsible', label: 'Responsible (R)' } }, schemaWith({}));
      expect(result.valid).toBe(false);
      expect(result.errors?.some(e => e.keyword === 'enum')).toBe(true);
    });

    it('should list the values, not the labels, as allowed values', () => {
      const result = validateData({ raci: 'unknown' }, schemaWith({}));
      expect(result.errors?.[0]?.params.allowedValues).toEqual(['responsible', 'accountable', 'consulted', 'informed', 'something', '']);
    });

    it('should accept an empty value only when the field is not required', () => {
      expect(validateData({ raci: '' }, schemaWith({})).valid).toBe(true);

      const result = validateData({ raci: '' }, schemaWith({ inputMode: 'required' }));
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.keyword).toBe('inputMode');
    });

    it('should treat a {value: ""} entry as the empty value', () => {
      const schema = { type: 'object', properties: { raci: { enum: [{ value: '', label: 'None' }, 'something'] } } };
      const result = validateData({ raci: 'unknown' }, schema);
      expect(result.errors?.[0]?.params.allowedValues).toEqual(['', 'something']);
    });

    it('should compare number values', () => {
      const schema = { type: 'integer', enum: [{ value: 1, label: 'Low' }, { value: 2, label: 'High' }] };
      expect(validateData(2, schema).valid).toBe(true);
      expect(validateData(3, schema).valid).toBe(false);
    });

    describe('with description, color and icon', () => {
      const entries = [
        { value: 'on_hold', label: 'On hold', description: 'Waiting on the customer', color: 'amber', icon: 'circle-pause' },
        'active'
      ];
      const schema = { type: 'object', properties: { status: { format: 'enum', enum: entries } } };

      it('should accept the value', () => {
        expect(validateData({ status: 'on_hold' }, schema).valid).toBe(true);
        expect(validateData({ status: 'active' }, schema).valid).toBe(true);
      });

      it.each(['Waiting on the customer', 'amber', 'circle-pause'])('should reject %s, which is not a value', (value) => {
        const result = validateData({ status: value }, schema);
        expect(result.valid).toBe(false);
        expect(result.errors?.[0]?.keyword).toBe('enum');
      });

      it('should list only the values as allowed values', () => {
        const result = validateData({ status: 'unknown' }, schema);
        expect(result.errors?.[0]?.params.allowedValues).toEqual(['on_hold', 'active', '']);
      });
    });

    it('should validate {value, label} entries in nested objects', () => {
      const schema = { type: 'object', properties: { assignment: schemaWith({}) } };
      expect(validateData({ assignment: { raci: 'consulted' } }, schema).valid).toBe(true);

      const result = validateData({ assignment: { raci: 'Consulted (C)' } }, schema);
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.instancePath).toBe('/assignment/raci');
    });
  });

  describe('Format: object', () => {
    it('should accept objects', () => {
      const schema = { type: 'object', format: 'object' };

      expect(validateData({}, schema).valid).toBe(true);
      expect(validateData({ key: 'value' }, schema).valid).toBe(true);
    });

    it('should infer type object when no type is given', () => {
      const schema = { format: 'object' };

      expect(validateData({ key: 'value' }, schema).valid).toBe(true);
      expect(validateData('{"key": "value"}', schema).valid).toBe(false);
      expect(validateData([1, 2], schema).valid).toBe(false);
    });

    it('should work in an object schema', () => {
      const schema = {
        type: 'object',
        properties: {
          settings: { type: 'object', format: 'object', default: {} }
        }
      };

      expect(validateData({ settings: { theme: 'dark' } }, schema).valid).toBe(true);
      expect(validateData({ settings: 'dark' }, schema).valid).toBe(false);
    });
  });

  describe('Format: array', () => {
    it('should accept arrays', () => {
      const schema = { type: 'array', format: 'array' };

      expect(validateData([], schema).valid).toBe(true);
      expect(validateData([1, 'two', { three: 3 }], schema).valid).toBe(true);
    });

    it('should infer type array when no type is given', () => {
      const schema = { format: 'array' };

      expect(validateData(['a', 'b'], schema).valid).toBe(true);
      expect(validateData('a,b', schema).valid).toBe(false);
      expect(validateData({ 0: 'a' }, schema).valid).toBe(false);
    });

    it('should work in an object schema', () => {
      const schema = {
        type: 'object',
        properties: {
          tags: { type: 'array', format: 'array', default: [] }
        }
      };

      expect(validateData({ tags: ['a', 'b'] }, schema).valid).toBe(true);
      expect(validateData({ tags: 'a' }, schema).valid).toBe(false);
    });
  });

  describe('inputMode: required validation', () => {
    it('should reject empty string when inputMode is required', () => {
      const schema = {
        type: 'object',
        properties: {
          name: { type: 'string', inputMode: 'required' }
        }
      };
      
      const result = validateData({ name: '' }, schema);
      expect(result.valid).toBe(false);
      expect(result.errors).toBeDefined();
      expect(result.errors?.[0]?.keyword).toBe('inputMode');
      expect(result.errors?.[0]?.message).toContain('must not be empty');
    });

    it('should reject null when inputMode is required', () => {
      const schema = {
        type: 'object',
        properties: {
          name: { type: ['string', 'null'], inputMode: 'required' }
        }
      };
      
      const result = validateData({ name: null }, schema);
      expect(result.valid).toBe(false);
      expect(result.errors).toBeDefined();
      expect(result.errors?.[0]?.keyword).toBe('inputMode');
      expect(result.errors?.[0]?.message).toContain('must not be null or undefined');
    });

    it('should reject undefined when inputMode is required', () => {
      const schema = {
        type: 'object',
        properties: {
          name: { type: 'string', inputMode: 'required' }
        }
      };
      
      const result = validateData({}, schema);
      expect(result.valid).toBe(false);
      expect(result.errors).toBeDefined();
      expect(result.errors?.[0]?.keyword).toBe('inputMode');
    });

    it('should accept non-empty string when inputMode is required', () => {
      const schema = {
        type: 'object',
        properties: {
          name: { type: 'string', inputMode: 'required' }
        }
      };
      
      expect(validateData({ name: 'not empty' }, schema).valid).toBe(true);
      expect(validateData({ name: ' ' }, schema).valid).toBe(true);
    });

    it('should reject empty string with any format when inputMode is required', () => {
      const schema = {
        type: 'object',
        properties: {
          jsonField: { type: 'string', format: 'json', inputMode: 'required' },
          htmlField: { type: 'string', format: 'html', inputMode: 'required' },
          textField: { type: 'string', format: 'text', inputMode: 'required' }
        }
      };
      
      expect(validateData({ jsonField: '', htmlField: '', textField: '' }, schema).valid).toBe(false);
      
      const jsonResult = validateData({ jsonField: '', htmlField: '<p>ok</p>', textField: 'ok' }, schema);
      expect(jsonResult.valid).toBe(false);
      
      const htmlResult = validateData({ jsonField: '{}', htmlField: '', textField: 'ok' }, schema);
      expect(htmlResult.valid).toBe(false);
      
      const textResult = validateData({ jsonField: '{}', htmlField: '<p>ok</p>', textField: '' }, schema);
      expect(textResult.valid).toBe(false);
    });

    it('should accept empty string when inputMode is not required', () => {
      const schema = {
        type: 'object',
        properties: {
          name: { type: 'string', inputMode: 'default' }
        }
      };
      
      expect(validateData({ name: '' }, schema).valid).toBe(true);
    });

    it('should validate multiple fields with inputMode required', () => {
      const schema = {
        type: 'object',
        properties: {
          name: { type: 'string', inputMode: 'required' },
          email: { type: 'string', format: 'email', inputMode: 'required' },
          notes: { type: 'string' }
        }
      };
      
      // All required fields filled - valid
      expect(validateData({ 
        name: 'John', 
        email: 'john@example.com',
        notes: 'Some notes'
      }, schema).valid).toBe(true);
      
      // Missing required name - invalid
      const result1 = validateData({ 
        email: 'john@example.com',
        notes: 'Some notes'
      }, schema);
      expect(result1.valid).toBe(false);
      expect(result1.errors?.some((e: any) => e.keyword === 'inputMode')).toBe(true);
      
      // Empty required email - invalid
      const result2 = validateData({ 
        name: 'John',
        email: '',
        notes: 'Some notes'
      }, schema);
      expect(result2.valid).toBe(false);
      expect(result2.errors?.some((e: any) => e.keyword === 'inputMode')).toBe(true);
    });
  });

  describe('Precision keyword', () => {
    it('should validate number with correct precision', () => {
      const schema = { type: 'number', precision: 2 };
      
      expect(validateData(10, schema).valid).toBe(true);
      expect(validateData(10.5, schema).valid).toBe(true);
      expect(validateData(10.55, schema).valid).toBe(true);
    });

    it('should reject number with too many decimal places', () => {
      const schema = { type: 'number', precision: 2 };
      
      const result = validateData(10.555, schema);
      expect(result.valid).toBe(false);
      expect(result.errors).toBeDefined();
      expect(result.errors?.[0]?.keyword).toBe('precision');
    });

    it('should validate integer with precision 0', () => {
      const schema = { type: 'number', precision: 0 };
      
      expect(validateData(10, schema).valid).toBe(true);
      expect(validateData(0, schema).valid).toBe(true);
      expect(validateData(-5, schema).valid).toBe(true);
    });

    it('should reject decimal with precision 0', () => {
      const schema = { type: 'number', precision: 0 };
      
      expect(validateData(10.5, schema).valid).toBe(false);
    });

    it('should handle precision values between 0 and 9', () => {
      for (let precision = 0; precision <= 9; precision++) {
        const schema = { type: 'number', precision };
        
        const validNumber = parseFloat('10.' + '5'.repeat(precision));
        expect(validateData(validNumber, schema).valid).toBe(true);
        
        if (precision < 9) {
          const invalidNumber = parseFloat('10.' + '5'.repeat(precision + 1));
          expect(validateData(invalidNumber, schema).valid).toBe(false);
        }
      }
    });
  });

  describe('Type inference', () => {
    it('should infer every JSON type when format json is provided without type', () => {
      const schema = { format: 'json' };

      expect(validateData('{"key": "value"}', schema).valid).toBe(true);
      expect(validateData({ key: 'value' }, schema).valid).toBe(true);
      expect(validateData([1, 2], schema).valid).toBe(true);
    });

    it('should infer integer and number types for numeric formats provided without type', () => {
      expect(validateData(5, { format: 'int32' }).valid).toBe(true);
      expect(validateData('5', { format: 'int32' }).valid).toBe(false);
      expect(validateData(9007199254740991, { format: 'int64' }).valid).toBe(true);
      expect(validateData(1.5, { format: 'double' }).valid).toBe(true);
      expect(validateData(1.5, { format: 'float' }).valid).toBe(true);
      expect(validateData('1.5', { format: 'float' }).valid).toBe(false);
    });

    it('should infer type integer or string for reference and parent provided without type', () => {
      expect(validateData(7, { format: 'reference' }).valid).toBe(true);
      expect(validateData(7, { format: 'parent' }).valid).toBe(true);
      expect(validateData('tkt_01h2x', { format: 'reference' }).valid).toBe(true);
      expect(validateData('tkt_01h2x', { format: 'parent' }).valid).toBe(true);
      expect(validateData(1.5, { format: 'reference' }).valid).toBe(false);
      expect(validateData(true, { format: 'reference' }).valid).toBe(false);
    });

    it('should infer type array for multi-reference provided without type', () => {
      expect(validateData([1, 2], { format: 'multi-reference' }).valid).toBe(true);
      expect(validateData(1, { format: 'multi-reference' }).valid).toBe(false);
    });

    it('should infer type string when a string format is provided without type', () => {
      const schema = { format: 'html' };

      expect(validateData('<p>Hello</p>', schema).valid).toBe(true);
      expect(validateData({ html: '<p>Hello</p>' }, schema).valid).toBe(false);
    });

    it('should validate nested properties with inferred types', () => {
      const schema = {
        type: 'object',
        properties: {
          data: { format: 'json' }  // Every JSON type inferred
        }
      };

      expect(validateData({ data: '{"key": "value"}' }, schema).valid).toBe(true);
      expect(validateData({ data: { key: 'value' } }, schema).valid).toBe(true);
    });

    it('should validate array items with inferred types', () => {
      const schema = {
        type: 'array',
        items: { format: 'html' }  // Type inferred as string
      };
      
      expect(validateData(['<p>Item 1</p>', '<p>Item 2</p>'], schema).valid).toBe(true);
    });
  });

  describe('Standard Formats - email', () => {
    it('should validate valid email addresses', () => {
      const schema = { type: 'string', format: 'email' };
      
      expect(validateData('user@example.com', schema).valid).toBe(true);
      expect(validateData('john.doe@company.co.uk', schema).valid).toBe(true);
    });

    it('should reject invalid email addresses', () => {
      const schema = { type: 'string', format: 'email' };
      
      expect(validateData('not-an-email', schema).valid).toBe(false);
      expect(validateData('missing@domain', schema).valid).toBe(false);
    });
  });

  describe('Standard Formats - date', () => {
    it('should validate valid dates', () => {
      const schema = { type: 'string', format: 'date' };
      
      expect(validateData('2023-12-07', schema).valid).toBe(true);
      expect(validateData('2024-01-01', schema).valid).toBe(true);
    });

    it('should reject invalid dates', () => {
      const schema = { type: 'string', format: 'date' };
      
      expect(validateData('2023-13-45', schema).valid).toBe(false);
      expect(validateData('not-a-date', schema).valid).toBe(false);
    });
  });

  describe('Standard Formats - uri', () => {
    it('should validate valid URIs', () => {
      const schema = { type: 'string', format: 'uri' };
      
      expect(validateData('https://example.com', schema).valid).toBe(true);
      expect(validateData('ftp://files.example.org', schema).valid).toBe(true);
    });

    it('should reject invalid URIs', () => {
      const schema = { type: 'string', format: 'uri' };
      
      expect(validateData('not a uri', schema).valid).toBe(false);
    });
  });

  describe('Standard Formats - iri (implemented by us)', () => {
    it('should validate valid IRIs', () => {
      const schema = { type: 'string', format: 'iri' };
      
      expect(validateData('https://example.com', schema).valid).toBe(true);
      expect(validateData('http://例え.jp', schema).valid).toBe(true);
    });

    it('should validate data URLs', () => {
      const schema = { type: 'string', format: 'iri' };
      
      expect(validateData('data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIyNCIgaGVpZ2h0PSIyNCIgdmlld0JveD0iMCAwIDI0IDI0IiBmaWxsPSJub25lIiBzdHJva2U9IiNmZmZmZmYiIHN0cm9rZS13aWR0aD0iMiIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBzdHJva2UtbGluZWpvaW49InJvdW5kIiBjbGFzcz0ibHVjaWRlIGx1Y2lkZS1zZXR0aW5ncy1pY29uIGx1Y2lkZS1zZXR0aW5ncyI+PHBhdGggZD0iTTkuNjcxIDQuMTM2YTIuMzQgMi4zNCAwIDAgMSA0LjY1OSAwIDIuMzQgMi4zNCAwIDAgMCAzLjMxOSAxLjkxNSAyLjM0IDIuMzQgMCAwIDEgMi4zMyA0LjAzMyAyLjM0IDIuMzQgMCAwIDAgMCAzLjgzMSAyLjM0IDIuMzQgMCAwIDEtMi4zMyA0LjAzMyAyLjM0IDIuMzQgMCAwIDAtMy4zMTkgMS45MTUgMi4zNCAyLjM0IDAgMCAxLTQuNjU5IDAgMi4zNCAyLjM0IDAgMCAwLTMuMzItMS45MTUgMi4zNCAyLjM0IDAgMCAxLTIuMzMtNC4wMzMgMi4zNCAyLjM0IDAgMCAwIDAtMy44MzFBMi4zNCAyLjM0IDAgMCAxIDYuMzUgNi4wNTFhMi4zNCAyLjM0IDAgMCAwIDMuMzE5LTEuOTE1Ii8+PGNpcmNsZSBjeD0iMTIiIGN5PSIxMiIgcj0iMyIvPjwvc3ZnPg==', schema).valid).toBe(true);
      expect(validateData('data:text/plain;charset=utf-8,Hello%20World', schema).valid).toBe(true);
    });

    it('should reject data URLs with characters a URI or IRI must percent-encode, as uri does', () => {
      const schema = { type: 'string', format: 'iri' };

      expect(validateData('data:text/html,<h1>Hello</h1>', schema).valid).toBe(false);
      expect(validateData('data:text/html,%3Ch1%3EHello%3C%2Fh1%3E', schema).valid).toBe(true);
    });

    it('should validate mailto URLs', () => {
      const schema = { type: 'string', format: 'iri' };
      
      expect(validateData('mailto:support@test.com', schema).valid).toBe(true);
      expect(validateData('mailto:user@example.org?subject=Test', schema).valid).toBe(true);
    });

    it('should reject invalid IRIs', () => {
      const schema = { type: 'string', format: 'iri' };
      
      expect(validateData('not an iri', schema).valid).toBe(false);
      expect(validateData('', schema).valid).toBe(false);
    });
  });

  describe('Standard Formats - iri-reference (implemented by us)', () => {
    it('should validate valid IRI references', () => {
      const schema = { type: 'string', format: 'iri-reference' };
      
      expect(validateData('https://example.com', schema).valid).toBe(true);
      expect(validateData('/path/to/resource', schema).valid).toBe(true);
      expect(validateData('../relative', schema).valid).toBe(true);
      expect(validateData('#fragment', schema).valid).toBe(true);
    });

    it('should reject invalid IRI references', () => {
      const schema = { type: 'string', format: 'iri-reference' };
      
      expect(validateData('has spaces', schema).valid).toBe(false);
      expect(validateData('has<brackets>', schema).valid).toBe(false);
    });
  });

  describe('Standard Formats - idn-email (implemented by us)', () => {
    it('should validate valid IDN emails', () => {
      const schema = { type: 'string', format: 'idn-email' };
      
      expect(validateData('user@example.com', schema).valid).toBe(true);
      expect(validateData('用户@例え.jp', schema).valid).toBe(true);
    });

    it('should reject invalid IDN emails', () => {
      const schema = { type: 'string', format: 'idn-email' };
      
      expect(validateData('not-an-email', schema).valid).toBe(false);
      expect(validateData('@nodomain', schema).valid).toBe(false);
      expect(validateData('user@', schema).valid).toBe(false);
    });
  });

  describe('Standard Formats - idn-hostname (implemented by us)', () => {
    it('should validate valid IDN hostnames', () => {
      const schema = { type: 'string', format: 'idn-hostname' };
      
      expect(validateData('example.com', schema).valid).toBe(true);
      expect(validateData('例え.jp', schema).valid).toBe(true);
      expect(validateData('subdomain.example.com', schema).valid).toBe(true);
    });

    it('should reject invalid IDN hostnames', () => {
      const schema = { type: 'string', format: 'idn-hostname' };
      
      expect(validateData('.starts-with-dot', schema).valid).toBe(false);
      expect(validateData('-starts-with-dash', schema).valid).toBe(false);
    });

    it('should accept a fully qualified name ending with a dot, as hostname does', () => {
      const schema = { type: 'string', format: 'idn-hostname' };

      expect(validateData('ends-with-dot.', schema).valid).toBe(true);
      expect(validateData('müller.de.', schema).valid).toBe(true);
    });
  });

  describe('Standard formats accept Unicode and validate the same as their idn/iri names', () => {
    const cases: Array<[string, string, Array<[string, boolean]>]> = [
      ['email', 'idn-email', [
        ['joerg@mueller.de', true],
        ['jörg@müller.de', true],
        ['用户@例え.jp', true],
        ['joerg@xn--mller-kva.de', true],
        ['jörg@müller', false],
        ['jö rg@müller.de', false],
        ['jörg @müller.de', false],
        ['jörg..x@müller.de', false],
        ['jörg@mül ler.de', false],
        ['a@b@müller.de', false],
        ['@müller.de', false]
      ]],
      ['hostname', 'idn-hostname', [
        ['mueller.de', true],
        ['müller.de', true],
        ['例え.jp', true],
        ['xn--mller-kva.de', true],
        ['müller..de', false],
        ['-müller.de', false],
        ['müller-.de', false],
        ['müller.de/pfad', false],
        ['jörg@müller.de', false],
        ['mül ler.de', false],
        [`${'ü'.repeat(70)}.de`, false]
      ]],
      ['uri', 'iri', [
        ['https://example.com/a', true],
        ['https://müller.de/straße?q=größe#top', true],
        ['http://例え.jp', true],
        ['mailto:jörg@müller.de', true],
        ['/straße', false],
        ['müller.de', false],
        ['https://mül ler.de', false]
      ]],
      ['uri-reference', 'iri-reference', [
        ['https://müller.de/straße', true],
        ['/straße', true],
        ['../größe', true],
        ['#größe', true],
        ['straße mit leerzeichen', false],
        ['<straße>', false]
      ]]
    ];

    describe.each(cases)('%s and %s', (standard, internationalized, values) => {
      it.each(values)('%s is valid: %s', (value, valid) => {
        expect(validateData(value, { type: 'string', format: standard }).valid).toBe(valid);
        expect(validateData(value, { type: 'string', format: internationalized }).valid).toBe(valid);
      });
    });
  });

  describe('Standard JSON Schema required array (object-level)', () => {
    it('should reject missing property when in required array', () => {
      const schema = {
        type: 'object',
        properties: {
          name: { type: 'string' },
          email: { type: 'string' }
        },
        required: ['name']
      };
      
      // Missing required 'name' property - should fail
      const result = validateData({ email: 'john@example.com' }, schema);
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.keyword).toBe('required');
    });

    it('should accept empty string for property in required array (standard behavior)', () => {
      const schema = {
        type: 'object',
        properties: {
          name: { type: 'string' }
        },
        required: ['name']
      };
      
      // Property exists but is empty string - should pass (standard JSON Schema)
      const result = validateData({ name: '' }, schema);
      expect(result.valid).toBe(true);
    });

    it('should accept property with value when in required array', () => {
      const schema = {
        type: 'object',
        properties: {
          name: { type: 'string' },
          email: { type: 'string' }
        },
        required: ['name']
      };
      
      expect(validateData({ name: 'John' }, schema).valid).toBe(true);
      expect(validateData({ name: 'John', email: 'john@example.com' }, schema).valid).toBe(true);
    });

    it('should differentiate between required array and inputMode required', () => {
      const schema = {
        type: 'object',
        properties: {
          // Standard required: property must exist, but empty string is OK
          field1: { type: 'string' },
          // inputMode required: property must have non-empty value
          field2: { type: 'string', inputMode: 'required' }
        },
        required: ['field1']
      };
      
      // field1 with empty string - valid (required array allows empty)
      expect(validateData({ field1: '', field2: 'value' }, schema).valid).toBe(true);
      
      // field1 missing - invalid (required array)
      expect(validateData({ field2: 'value' }, schema).valid).toBe(false);
      
      // field2 with empty string - invalid (inputMode: required)
      const result = validateData({ field1: 'value', field2: '' }, schema);
      expect(result.valid).toBe(false);
      expect(result.errors?.some((e: any) => e.keyword === 'inputMode')).toBe(true);
    });
  });

  describe('Enum with inputMode validation', () => {
    it('should allow empty string in enum without inputMode: required', () => {
      const schema = {
        type: 'object',
        properties: {
          status: { 
            type: 'string',
            enum: ['active', 'inactive', 'pending']
            // No inputMode: required, so empty should be allowed
          }
        }
      };
      
      // Empty string should be valid when inputMode is not "required"
      const result = validateData({ status: '' }, schema);
      expect(result.valid).toBe(true);
    });

    it('should reject empty string in enum with inputMode: required', () => {
      const schema = {
        type: 'object',
        properties: {
          status: { 
            type: 'string',
            enum: ['active', 'inactive', 'pending'],
            inputMode: 'required'
          }
        }
      };
      
      // Empty string should be invalid when inputMode is "required"
      const result = validateData({ status: '' }, schema);
      expect(result.valid).toBe(false);
      expect(result.errors?.[0]?.keyword).toBe('inputMode');
      expect(result.errors?.[0]?.message).toContain('must not be empty');
    });

    it('should accept valid enum value without inputMode: required', () => {
      const schema = {
        type: 'object',
        properties: {
          status: { 
            type: 'string',
            enum: ['active', 'inactive', 'pending']
          }
        }
      };
      
      expect(validateData({ status: 'active' }, schema).valid).toBe(true);
      expect(validateData({ status: 'inactive' }, schema).valid).toBe(true);
      expect(validateData({ status: 'pending' }, schema).valid).toBe(true);
    });

    it('should accept valid enum value with inputMode: required', () => {
      const schema = {
        type: 'object',
        properties: {
          status: { 
            type: 'string',
            enum: ['active', 'inactive', 'pending'],
            inputMode: 'required'
          }
        }
      };
      
      expect(validateData({ status: 'active' }, schema).valid).toBe(true);
      expect(validateData({ status: 'inactive' }, schema).valid).toBe(true);
      expect(validateData({ status: 'pending' }, schema).valid).toBe(true);
    });

    it('should reject invalid enum value regardless of inputMode', () => {
      const schemaWithoutRequired = {
        type: 'object',
        properties: {
          status: { 
            type: 'string',
            enum: ['active', 'inactive', 'pending']
          }
        }
      };
      
      const schemaWithRequired = {
        type: 'object',
        properties: {
          status: { 
            type: 'string',
            enum: ['active', 'inactive', 'pending'],
            inputMode: 'required'
          }
        }
      };
      
      expect(validateData({ status: 'invalid' }, schemaWithoutRequired).valid).toBe(false);
      expect(validateData({ status: 'invalid' }, schemaWithRequired).valid).toBe(false);
    });

    it('should not add empty string to enum if already present', () => {
      const schema = {
        type: 'object',
        properties: {
          status: { 
            type: 'string',
            enum: ['', 'active', 'inactive']
            // Empty string already in enum
          }
        }
      };
      
      // Empty string should be valid
      expect(validateData({ status: '' }, schema).valid).toBe(true);
      expect(validateData({ status: 'active' }, schema).valid).toBe(true);
    });
  });

  describe('inputMode: readonly/disabled/hidden validation', () => {
    it('should NOT validate constraints for empty readonly fields', () => {
      const schema = {
        type: 'object',
        properties: {
          name: { 
            type: 'string', 
            minLength: 5,
            inputMode: 'readonly' 
          }
        }
      };
      
      // Empty readonly field should pass even with minLength constraint
      const result = validateData({ name: '' }, schema);
      expect(result.valid).toBe(true);
    });

    it('should NOT validate constraints for empty disabled fields', () => {
      const schema = {
        type: 'object',
        properties: {
          email: { 
            type: 'string', 
            format: 'email',
            minLength: 5,
            inputMode: 'disabled' 
          }
        }
      };
      
      // Empty disabled field should pass even with minLength and format constraints
      const result = validateData({ email: '' }, schema);
      expect(result.valid).toBe(true);
    });

    it('should NOT validate constraints for empty hidden fields', () => {
      const schema = {
        type: 'object',
        properties: {
          id: { 
            type: 'string', 
            pattern: '^[0-9]+$',
            minLength: 3,
            inputMode: 'hidden' 
          }
        }
      };
      
      // Empty hidden field should pass even with pattern and minLength constraints
      const result = validateData({ id: '' }, schema);
      expect(result.valid).toBe(true);
    });

    it('should validate format when readonly field has non-empty value', () => {
      const schema = {
        type: 'object',
        properties: {
          email: { 
            type: 'string', 
            format: 'email',
            inputMode: 'readonly' 
          }
        }
      };
      
      // Invalid email should fail validation
      const invalidResult = validateData({ email: 'not-an-email' }, schema);
      expect(invalidResult.valid).toBe(false);
      expect(invalidResult.errors?.[0]?.keyword).toBe('format');
      
      // Valid email should pass
      const validResult = validateData({ email: 'user@example.com' }, schema);
      expect(validResult.valid).toBe(true);
    });

    it('should validate format when disabled field has non-empty value', () => {
      const schema = {
        type: 'object',
        properties: {
          url: { 
            type: 'string', 
            format: 'uri',
            inputMode: 'disabled' 
          }
        }
      };
      
      // Invalid URL should fail validation
      const invalidResult = validateData({ url: 'not a url' }, schema);
      expect(invalidResult.valid).toBe(false);
      expect(invalidResult.errors?.[0]?.keyword).toBe('format');
      
      // Valid URL should pass
      const validResult = validateData({ url: 'https://example.com' }, schema);
      expect(validResult.valid).toBe(true);
    });

    it('should NOT validate pattern for hidden fields regardless of value', () => {
      const schema = {
        type: 'object',
        properties: {
          code: { 
            type: 'string', 
            pattern: '^[A-Z]{3}$',
            inputMode: 'hidden' 
          }
        }
      };
      
      // Invalid pattern should still pass (pattern not enforced on hidden)
      const invalidResult = validateData({ code: 'ABC123' }, schema);
      expect(invalidResult.valid).toBe(true);
      
      // Valid pattern should pass
      const validResult = validateData({ code: 'ABC' }, schema);
      expect(validResult.valid).toBe(true);
    });

    it('should NOT validate minLength/maxLength for empty readonly fields with required', () => {
      const schema = {
        type: 'object',
        properties: {
          name: { 
            type: 'string', 
            minLength: 5,
            maxLength: 50,
            inputMode: 'readonly' 
          }
        },
        required: ['name']
      };
      
      // Empty readonly field should pass even with schema-level required and minLength/maxLength
      const result = validateData({ name: '' }, schema);
      expect(result.valid).toBe(true);
    });

    it('should NOT validate minLength/maxLength/pattern for readonly fields regardless of value', () => {
      const schema = {
        type: 'object',
        properties: {
          name: { 
            type: 'string', 
            minLength: 5,
            inputMode: 'readonly' 
          }
        }
      };
      
      // Too short value should still pass (minLength not enforced on readonly)
      const invalidResult = validateData({ name: 'abc' }, schema);
      expect(invalidResult.valid).toBe(true);
      
      // Any length should pass
      const validResult = validateData({ name: 'abcde' }, schema);
      expect(validResult.valid).toBe(true);
    });

    it('should handle multiple readonly fields with different validation rules', () => {
      const schema = {
        type: 'object',
        properties: {
          email: { 
            type: 'string', 
            format: 'email',
            minLength: 5,
            inputMode: 'readonly' 
          },
          age: {
            type: 'number',
            minimum: 0,
            inputMode: 'readonly'
          },
          status: {
            type: 'string',
            enum: ['active', 'inactive'],
            inputMode: 'disabled'
          }
        }
      };
      
      // All empty should pass
      const emptyResult = validateData({ email: '', age: null, status: '' }, schema);
      expect(emptyResult.valid).toBe(true);
      
      // Valid values should pass
      const validResult = validateData({ 
        email: 'user@example.com', 
        age: 25,
        status: 'active'
      }, schema);
      expect(validResult.valid).toBe(true);
      
      // Invalid email format should fail (has value, so format is checked)
      const invalidEmailResult = validateData({ 
        email: 'invalid', 
        age: 25,
        status: 'active'
      }, schema);
      expect(invalidEmailResult.valid).toBe(false);
      expect(invalidEmailResult.errors?.[0]?.keyword).toBe('format');
    });
  });

});
