# Plan: JsonLogic checks for the JsonLogic kind formats

Status: not started. The formats exist since 2026-12-04. Until this plan is done they are checked as plain `jsonlogic` is, without checks of their own.

## Where things stand

| Format | Holds | Column |
|---|---|---|
| `jsonlogic` | a rule, or an entry array (guessed) | all rule columns below, today |
| `jsonlogic-select` | a bare rule, true or false | `entities.select_rule` |
| `jsonlogic-validation` | `[{code, message, jsonlogic}]` | `entities.validation_rules` |
| `jsonlogic-computed` | `[{name, jsonlogic}]` | `entities.computed_fields` |
| `jsonlogic-input-type` | a bare rule whose result is an input type | `fields.input_type_rule` |
| `jsonlogic-filter` | a definition object; its `filter` property holds a rule, true or false | `fields.filter` |
| `jsonlogic-rollup` | a definition object; its `filter` property holds a rule | `fields.rollup` |

- **`jsonlogic`** runs `validateJsonLogic()` in `src/jsonlogic/validate.ts`. It checks operators, arity, `let`/`set_record`/array-operation scopes and `$` variables. It guesses entry arrays in `detectEntryKind()`: an array with any `code` or `message` is taken for validation rules, any other array of `jsonlogic` entries for computed fields.
- **The six kind formats** are listed in `JSONLOGIC_KIND_FORMATS` (`src/formats/jsonlogic-kinds.ts`). `preprocessSchema()` attaches `JSONLOGIC_KEYWORD` with the format name, and errors report that name in `params.format`.
  - The four rule kinds run `validateJsonLogic()`, guessing included. A select rule therefore also accepts an entry array, and allows `$old` and `$mode`.
  - `jsonlogic-filter` and `jsonlogic-rollup` (`JSONLOGIC_DEFINITION_FORMATS`) run `validateJsonLogicDefinition()`. The value must be an object, and its `filter` property is checked like a `jsonlogic` value with the full operator set, with paths under `/filter`. Their other properties are not checked.

## Target

| Format | Shape | Operators | `$` variables | Result |
|---|---|---|---|---|
| `jsonlogic-select` | bare rule | all | `$today`, `$now`, `$user_id`, `$role_ids` | boolean |
| `jsonlogic-validation` | entry array, no guessing | all | all six (`$old`, `$mode` included) | any |
| `jsonlogic-computed` | entry array, no guessing | all | all six | any |
| `jsonlogic-input-type` | bare rule | all | open question 1 | an input type |
| `jsonlogic-filter` | object; `filter` property a bare rule | a subset (open question 7) | open question 1 | boolean |
| `jsonlogic-rollup` | object; `filter` property as for format `jsonlogic-filter` | as for `jsonlogic-filter` | as for `jsonlogic-filter` | n/a |
| `jsonlogic` | unchanged | all | unchanged | any |

The variable sets come from the comment on `RESERVED_VARIABLES` in `src/jsonlogic/operators.ts`: `$old` and `$mode` exist only for computed fields and validation rules.

## Steps

1. **Pass the kind into the validator.** `validateJsonLogic(input, kind?)`, where `kind` is `rule`, `validation_rules` or `computed_fields`. Without a kind it guesses as today, so plain `jsonlogic` does not change. With an entry kind, a value that is not an array is an error, and `detectEntryKind()` is skipped. With `rule`, an entry array is already rejected by the walk (multi-key objects), but give it a clearer message that names the right format. `checkRule()` is where the kind takes effect. The keyword (`src/keywords/jsonlogic.ts`) already knows the format name, so it only has to pass the kind.
2. **Variables per kind.** Split `RESERVED_VARIABLES` into the set every rule gets and the set only write rules get (`$old`, `$mode`). Carry the allowed set in `Scope`, and have `checkVariable()` read it from there. The sync test keeps comparing the union with `build_record_logic_trigger()`.
3. **Result check.** Add `returns` to `OperatorSpec`, with one of three values:
   - `boolean` (`==`, `!=`, `<`, `!`, `!!`, ...)
   - a concrete non-boolean type (`+`, `cat`, `map`, `missing`, ...)
   - `value`: depends on the data (`var`, `if`, `?:`, `and`, `or`, `let`, ...)

   Take each operator's result from the backend's `evaluate_json_logic()`, in the file the snapshot names under `operators.file`. Add `resultIssues(rule, expected)`:
   - **Literal:** must match (`true`/`false`, or an input type string).
   - **Operator with a concrete type:** must match.
   - **`if` / `?:`:** check every result branch.
   - **`and` / `or`:** check every operand, if the backend returns an operand (open question 2).
   - **Anything else:** passes.

   Input type strings are read from `inputMode.enum` in `vocabulary.json`, never copied (open question 3).
4. **Definitions (`jsonlogic-filter`, `jsonlogic-rollup`).** Check the `filter` property as a bare filter rule: steps 1–3 with the `filter` operator subset (open question 7). Check the other properties once they are defined (open question 4). Both happen in `validateJsonLogicDefinition()`.
5. **Sync test (optional).** `shippedRules()` in `src/__tests__/jsonlogic-backend-sync.test.ts` finds rules by scanning SQL string literals, without their column, and checks them with the guessing validator. To check each shipped rule with its own format (catching `$old` in a select rule), record the column per rule in the snapshot `vendor/jsonlogic-backend.json`.
6. **Descriptions.** Remove "validates the same as jsonlogic" and "the rule validates the same as jsonlogic" from the six descriptions in `src/vocabulary.json`, and run `pnpm generate:formats`.
7. **Tests** (`src/__tests__/data-validation.test.ts`, `vocabulary.test.ts`):
   - Replace the "should validate the same as jsonlogic" tests of the kinds.
   - Wrong shape per format: an entry array in a bare-rule format, and a bare rule in an entry format.
   - `$old` and `$mode` are rejected in `jsonlogic-select` and accepted in validation and computed rules.
   - Non-boolean roots (`42`, `"x"`, `{"+": [1, 2]}`, an `if` with a numeric branch) are rejected in `jsonlogic-select` and under `filter`, while `var` passes.
   - Operators outside the subset under `filter`.
   - Input type results.
   - Definition properties besides `filter`.
   - The generic rules: `inputMode` required, empty value, readonly/disabled/hidden (`describeInputModeRules`).
8. **Docs.** Describe the per-format checks in the `jsonlogic` section of `agents.md`. The same section says the sync test is skipped without a backend checkout; it now uses the committed snapshot. Fix that too.

## Open questions

1. Which `$` variables do a filter and an input type rule get?
2. Do `and` and `or` in the backend's `evaluate_json_logic()` return a boolean or an operand? Does a select rule with a non-boolean result fail, or count as truthy? If it counts as truthy, the result check is a lint, not a correctness check.
3. Are the results of an input type rule exactly the `inputMode` values? The shipped rule returns `required` and `hidden`.
4. The `jsonlogic-filter` and `jsonlogic-rollup` definitions: which properties besides `filter`, which are required, and their types.
5. Do `{}`, `""` and `null` mean "no rule" for every kind, and `[]` "no entries" for the entry kinds?
6. Plain `jsonlogic`: once every column uses a kind format, does it keep guessing, or accept bare rules only?
7. Which operators may the rule under `filter` use? It is a subset of the full set, which is checked for now.

## Out of scope

A JsonLogic editor in the frontend. `apps/frontend/src/components/form/controls.ts` has no control for `jsonlogic` or its kinds today.
