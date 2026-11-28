import Ajv from 'ajv';

/**
 * Base64 without line breaks (RFC 4648, section 4): groups of four characters, the last
 * one padded with "=". The empty string encodes no bytes.
 *
 * This replaces the ajv-formats byte validator, whose regex has the multiline flag: ^ and $
 * match at every line break there, and an empty line matches, so any string containing a
 * newline passed ("not base64!\n").
 */
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/**
 * Format validation for 'byte' format
 */
export function validateByteFormat(data: string): boolean {
  return typeof data === 'string' && BASE64.test(data);
}

/**
 * Add 'byte' format to AJV instance. Must run after ajv-formats, whose validator it replaces
 */
export function addByteFormat(ajv: Ajv): void {
  ajv.addFormat('byte', {
    type: 'string',
    validate: validateByteFormat
  });
}
