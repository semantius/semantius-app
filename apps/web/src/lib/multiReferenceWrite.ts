/**
 * A multi-reference value is read-only on the record: it is the list of keys
 * the junction currently holds, which `get_schema` names `{field}_get`.
 * Posting that list back under that name is rejected. Changes go in
 * `{field}_set` as the full replacement list, and only when the list actually
 * changed — the same "untouched is omitted" rule as a persisted file with no
 * new `content`.
 */

function keyList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item) => item != null && item !== '').map(String)
}

/** Whether two multi-reference values name the same keys, ignoring order. */
export function sameKeyList(a: unknown, b: unknown): boolean {
  const left = keyList(a)
  const right = keyList(b)
  if (left.length !== right.length) return false
  const counts = new Map<string, number>()
  for (const key of left) counts.set(key, (counts.get(key) ?? 0) + 1)
  for (const key of right) {
    const remaining = counts.get(key)
    if (!remaining) return false
    counts.set(key, remaining - 1)
  }
  return true
}

/**
 * Drop each multi-reference field from the write body and, when its keys
 * differ from the form's starting value, put the replacement list on
 * `{field}_set`: the property's name with its `_get` replaced by `_set`.
 *
 * Fields that never entered `cleanedValue` (disabled, not sent) are left
 * alone. Validation has already seen the arrays under their real names.
 */
export function applyMultiReferenceWrites(
  cleanedValue: Record<string, unknown>,
  properties: Record<string, unknown>,
  initial: Record<string, unknown>,
): void {
  for (const [key, propSchema] of Object.entries(properties)) {
    const format = propSchema && typeof propSchema === 'object' && 'format' in propSchema
      ? (propSchema as { format?: unknown }).format
      : undefined
    if (format !== 'multi-reference') continue
    if (!Object.prototype.hasOwnProperty.call(cleanedValue, key)) continue
    const next = cleanedValue[key]
    delete cleanedValue[key]
    if (!sameKeyList(next, initial[key])) {
      cleanedValue[key.replace(/_get$/, '_set')] = Array.isArray(next) ? next : []
    }
  }
}
