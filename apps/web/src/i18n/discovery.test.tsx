import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { bootApp } from '@/test/appHarness'
import {
  ANY_SEGMENT,
  MODULE_ROOT,
  SOURCE_LANGUAGE,
  type MetadataId,
  messageId,
  metadataText,
  resetSourceIndex,
  translationsUrl,
} from '@/i18n'
import { disableCollector, enableCollector, flush } from '@/i18n/missing'

/**
 * Discovery's one non-render signal: a model attribute that is EMPTY now.
 *
 * Everything else discovery does is driven by the app painting a string, and
 * an attribute that has been cleared paints nothing — so without this the key
 * would sit in `en-US.json` forever with a translation under it in every
 * language, and no amount of running the app could ever notice. The chain runs
 * for real against the dev server's endpoint, the same one `pnpm dev` answers:
 * the model goes blank, the index entry goes, and the languages follow.
 *
 * The probe keys are `_vitest_` fields no model has, and the second test cleans
 * up after itself — the first is the cleanup, which is the thing under test.
 */

const ID: MetadataId = [MODULE_ROOT, 'admin', 'users', 'field', '_vitest_note', 'description']
const KEY = messageId({ id: ID, defaultMessage: '' })

const UNFILLED: MetadataId = [MODULE_ROOT, 'admin', 'users', 'field', '_vitest_never_set', 'description']
const UNFILLED_KEY = messageId({ id: UNFILLED, defaultMessage: '' })

/** A fixture module's name — its slug has the shape `src/test/moduleFixture.ts` gives one. */
const FIXTURE: MetadataId = [MODULE_ROOT, 'vitest_probe00', 'name']
const FIXTURE_KEY = messageId({ id: FIXTURE, defaultMessage: '' })

/** A field covered generically, rendered on one entity, and overridden on another. */
const GENERIC: MetadataId = [MODULE_ROOT, ANY_SEGMENT, ANY_SEGMENT, 'field', '_vitest_audited_by', 'title']
const GENERIC_KEY = messageId({ id: GENERIC, defaultMessage: '' })
const COVERED: MetadataId = [MODULE_ROOT, 'admin', 'users', 'field', '_vitest_audited_by', 'title']
const COVERED_KEY = messageId({ id: COVERED, defaultMessage: '' })
const OVERRIDE: MetadataId = [MODULE_ROOT, 'admin', 'roles', 'field', '_vitest_audited_by', 'title']
const OVERRIDE_KEY = messageId({ id: OVERRIDE, defaultMessage: '' })

/** A module that exists on a tenant but does not ship with the app. */
const TENANT_MODULE: MetadataId = [MODULE_ROOT, 'equipment-maintenance', 'name']
const TENANT_MODULE_KEY = messageId({ id: TENANT_MODULE, defaultMessage: '' })

async function record(locale: string): Promise<Record<string, string>> {
  const res = await fetch(translationsUrl(locale))
  return (await res.json()) as Record<string, string>
}

async function write(locale: string, key: string, translation: string): Promise<void> {
  await fetch(translationsUrl(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ locale, key, translation }),
  })
}

beforeEach(async () => {
  // OFF BEFORE THE BOOT, not after it. The setup enables the collector for
  // every test, and `bootApp()` renders the chrome — including whatever
  // modules `get_userinfo` answers with. Browser workers run four files at a
  // time against ONE tenant, so a `_vitest_` fixture module another file has
  // created mid-run is live in that answer, and booting with the collector on
  // records its name into the shipped index under a slug no screen will ever
  // render again. These tests drive the collector by hand anyway.
  disableCollector()
  await bootApp()
  disableCollector()
  resetSourceIndex()
})

afterEach(async () => {
  await write(SOURCE_LANGUAGE, KEY, '')
  await write(SOURCE_LANGUAGE, UNFILLED_KEY, '')
  await write(SOURCE_LANGUAGE, FIXTURE_KEY, '')
  await write(SOURCE_LANGUAGE, GENERIC_KEY, '')
  await write(SOURCE_LANGUAGE, COVERED_KEY, '')
  await write(SOURCE_LANGUAGE, OVERRIDE_KEY, '')
  await write('de-DE', KEY, '')
  await write('de-DE', UNFILLED_KEY, '')
  resetSourceIndex()
})

describe('a model attribute that has been cleared', () => {
  it('leaves the index, and takes every language with it', async () => {
    await write(SOURCE_LANGUAGE, KEY, 'A description somebody generated and regretted')
    await write('de-DE', KEY, 'Eine generierte Beschreibung')
    expect((await record(SOURCE_LANGUAGE))[KEY]).toBeTruthy()
    expect((await record('de-DE'))[KEY]).toBeTruthy()

    enableCollector()
    // What the model now answers for that field. Nothing renders.
    expect(metadataText(ID, '')).toBe('')
    await flush()
    disableCollector()

    expect((await record(SOURCE_LANGUAGE))[KEY]).toBeUndefined()
    expect((await record('de-DE'))[KEY]).toBeUndefined()
  })

  it('writes nothing for an attribute that was never filled', async () => {
    // The common case by far: most fields have no description and never did.
    // A request per empty attribute per page would be the cost of getting this
    // wrong, so the collector checks the index before it sends anything.
    enableCollector()
    expect(metadataText(UNFILLED, undefined)).toBeUndefined()
    await flush()
    disableCollector()

    expect((await record(SOURCE_LANGUAGE))[UNFILLED_KEY]).toBeUndefined()
    expect((await record('de-DE'))[UNFILLED_KEY]).toBeUndefined()
  })

  it('is outvoted by a real render of the same key in the same batch', async () => {
    await write(SOURCE_LANGUAGE, KEY, 'The old wording')
    resetSourceIndex()

    enableCollector()
    // A cleared report first, then the text: one entity's schema can be walked
    // before another supplies the same key, and absence must never win.
    metadataText(ID, '')
    expect(metadataText(ID, 'The new wording')).toBe('The new wording')
    await flush()
    disableCollector()

    expect((await record(SOURCE_LANGUAGE))[KEY]).toBe('The new wording')
  })
})

describe('a field the generic entry covers', () => {
  it('is not recorded per entity once the index has module.*.*.field…', async () => {
    // `created_by` on every entity is one entry, not one per entity: the
    // generic key is what a translator fills, and the qualified key is not
    // missing. A real key in the same batch shows the collector did run.
    await write(SOURCE_LANGUAGE, GENERIC_KEY, 'Audited By')
    resetSourceIndex()

    enableCollector()
    expect(metadataText(COVERED, 'Audited By')).toBe('Audited By')
    expect(metadataText(ID, 'A real description')).toBe('A real description')
    await flush()
    disableCollector()

    const index = await record(SOURCE_LANGUAGE)
    expect(index[KEY]).toBe('A real description')
    expect(index[GENERIC_KEY]).toBe('Audited By')
    expect(index[COVERED_KEY]).toBeUndefined()
  })

  it("keeps an entity's own key up to date — that is a deliberate override", async () => {
    await write(SOURCE_LANGUAGE, GENERIC_KEY, 'Audited By')
    await write(SOURCE_LANGUAGE, OVERRIDE_KEY, 'Checked By')
    resetSourceIndex()

    enableCollector()
    expect(metadataText(OVERRIDE, 'Reviewed By')).toBe('Reviewed By')
    await flush()
    disableCollector()

    expect((await record(SOURCE_LANGUAGE))[OVERRIDE_KEY]).toBe('Reviewed By')
  })
})

describe('a fixture module', () => {
  it('is never recorded, whoever renders it', async () => {
    // Tests create `_vitest_` modules on the shared tenant, and every file that
    // renders the module list while one exists renders its name — six such keys
    // were once committed to en-US.json. The setup tells the collector to
    // ignore them; a real key in the same batch shows the collector did run.
    enableCollector()
    expect(metadataText(FIXTURE, '_vitest_probe00')).toBe('_vitest_probe00')
    expect(metadataText(ID, 'A real description')).toBe('A real description')
    await flush()
    disableCollector()

    const index = await record(SOURCE_LANGUAGE)
    expect(index[KEY]).toBe('A real description')
    expect(index[FIXTURE_KEY]).toBeUndefined()
  })
})

describe("a tenant's own module", () => {
  it('is never recorded — only shipped modules belong in the language files', async () => {
    // Any module someone created on the shared tenant is rendered by the
    // module list, and was once recorded into en-US.json with an empty entry
    // in every language (`src/i18n/shippedModules.ts`). Not a fixture slug, so
    // the setup's `ignoreKeys` does not cover it: the collector's own rule does.
    enableCollector()
    expect(metadataText(TENANT_MODULE, 'Equipment Maintenance')).toBe('Equipment Maintenance')
    expect(metadataText(ID, 'A real description')).toBe('A real description')
    await flush()
    disableCollector()

    const index = await record(SOURCE_LANGUAGE)
    expect(index[KEY]).toBe('A real description')
    expect(index[TENANT_MODULE_KEY]).toBeUndefined()
  })
})
