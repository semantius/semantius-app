/**
 * Format validators for SemSchema
 *
 * Includes:
 * 1. Custom SemSchema formats (not in JSON Schema spec): json, html, text, multiline, markdown, code, jsonata, jsonlogic and its kinds (jsonlogic-select, ..., jsonlogic-filter, jsonlogic-rollup), reference, parent, reference-polymorph, multi-reference, rating, file
 * 2. email, hostname, uri, uri-reference with Unicode, and their idn/iri names, which validate the same
 * 3. byte, as strict base64 without line breaks, which replaces the ajv-formats validator
 */
import Ajv from 'ajv';
import { addJsonFormat } from './json';
import { addHtmlFormat } from './html';
import { addTextFormat } from './text';
import { addMultilineFormat } from './multiline';
import { addMarkdownFormat } from './markdown';
import { addCodeFormat } from './code';
import { addJsonataFormat } from './jsonata';
import { addJsonlogicFormat } from './jsonlogic';
import { addJsonlogicKindFormats } from './jsonlogic-kinds';
import { addReferenceFormat } from './reference';
import { addParentFormat } from './parent';
import { addReferencePolymorphFormat } from './reference-polymorph';
import { addMultiReferenceFormat } from './multi-reference';
import { addRatingFormat } from './rating';
import { addFileFormat } from './file';
import { addByteFormat } from './byte';
import { addInternationalizedFormats } from './internationalized';
import { TYPE_NAME_FORMATS } from '../utils';

export { validateJsonFormat, addJsonFormat } from './json';
export { validateHtmlFormat, addHtmlFormat } from './html';
export { validateTextFormat, addTextFormat } from './text';
export { validateMultilineFormat, addMultilineFormat } from './multiline';
export { validateMarkdownFormat, addMarkdownFormat } from './markdown';
export { validateCodeFormat, addCodeFormat } from './code';
export { validateJsonataFormat, addJsonataFormat } from './jsonata';
export { validateJsonlogicFormat, addJsonlogicFormat } from './jsonlogic';
export { JSONLOGIC_KIND_FORMATS, addJsonlogicKindFormats } from './jsonlogic-kinds';
export { validateReferenceFormat, addReferenceFormat } from './reference';
export { validateParentFormat, addParentFormat } from './parent';
export { validateReferencePolymorphFormat, addReferencePolymorphFormat } from './reference-polymorph';
export { validateMultiReferenceFormat, addMultiReferenceFormat } from './multi-reference';
export { validateRatingFormat, addRatingFormat } from './rating';
export { validateFileFormat, addFileFormat } from './file';
export { validateByteFormat, addByteFormat } from './byte';
export {
  validateEmail,
  validateHostname,
  validateUri,
  validateUriReference,
  addInternationalizedFormats
} from './internationalized';

/**
 * Add all format validators to AJV instance (after ajv-formats)
 * - Custom formats: json, html, text, multiline, markdown, code, jsonata, jsonlogic and its kinds (jsonlogic-select, ..., jsonlogic-filter, jsonlogic-rollup), reference, parent, reference-polymorph, multi-reference, rating, file
 * - email, hostname, uri, uri-reference with Unicode, and idn-email, idn-hostname, iri, iri-reference
 * - byte, as strict base64 (the ajv-formats validator accepts any string with a newline)
 * - JSON type names, enum, color and icon, which have no check of their own
 */
export function addAllFormats(ajv: Ajv): void {
  // Custom SemSchema formats
  addJsonFormat(ajv);
  addHtmlFormat(ajv);
  addTextFormat(ajv);
  addMultilineFormat(ajv);
  addMarkdownFormat(ajv);
  addCodeFormat(ajv);
  addJsonataFormat(ajv);
  addJsonlogicFormat(ajv);
  addJsonlogicKindFormats(ajv);
  addReferenceFormat(ajv);
  addParentFormat(ajv);
  addReferencePolymorphFormat(ajv);
  addMultiReferenceFormat(ajv);
  addRatingFormat(ajv);
  addFileFormat(ajv);
  // Replaces the ajv-formats byte validator, as addInternationalizedFormats does for its formats
  addByteFormat(ajv);
  // Standard formats accept Unicode; each validates the same as its idn/iri name
  addInternationalizedFormats(ajv);
  // The type these imply (see preprocessSchema) and the enum keyword do the validation, and
  // color and icon accept any string; registering them keeps AJV from warning "unknown format ... ignored" on every compile.
  // A filter field's value is the boolean the database computes; its type does the validation.
  for (const name of [...TYPE_NAME_FORMATS, 'enum', 'color', 'icon', 'filter']) {
    ajv.addFormat(name, true);
  }
}
