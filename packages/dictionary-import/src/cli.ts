import { parseArgs } from 'node:util'
import { createDb, runMigrations } from '@el/db'
import { rebuildDictionary } from './rebuild.js'
import {
  FREEDICT_DIR_URL,
  KAIKKI_EN_URL,
  KAIKKI_RU_URL,
  resolveFreeDict,
  resolveSource,
} from './source-file.js'

// `pnpm dict:import` (ARCHITECTURE §6): always rebuilds the whole dictionary in a fixed order:
// Kaikki English → FreeDict merge → Kaikki Russian forms → lexicons.
const USAGE = `Usage: pnpm dict:import --kaikki-en <src> [--freedict <src>] [--kaikki-ru <src>] [--refresh]
       pnpm dict:import:all        (all three sources with their default downloads)

  <src> is a local file, a URL, or "default".
  --kaikki-en  Kaikki English JSONL (.jsonl or .jsonl.gz); default:
               ${KAIKKI_EN_URL}
  --freedict   FreeDict eng-rus TEI (.tei or the release .src.tar.xz); default: the newest release in
               ${FREEDICT_DIR_URL} (SHA-512 checked)
  --kaikki-ru  Kaikki Russian JSONL (Russian word forms and verb aspect pairs); default:
               ${KAIKKI_RU_URL}
  --refresh    download again even if a file is already in data/dictionaries/`

const log = (m: string) => console.log(m)
const n = (x: number) => x.toLocaleString('en')

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      'kaikki-en': { type: 'string' },
      freedict: { type: 'string' },
      'kaikki-ru': { type: 'string' },
      refresh: { type: 'boolean', default: false },
      help: { type: 'boolean', default: false },
    },
  })
  const kaikki = values['kaikki-en']
  if (values.help || kaikki === undefined) {
    console.log(USAGE)
    return values.help ? 0 : 1
  }
  const databaseUrl = process.env.DATABASE_URL ?? 'postgres://el:el@127.0.0.1:5432/english_learning'
  const dl = { refresh: values.refresh, log }
  const kaikkiEn = await resolveSource(kaikki === 'default' ? KAIKKI_EN_URL : kaikki, dl)
  const freedict = values.freedict === undefined ? undefined : await resolveFreeDict(values.freedict, dl)
  const ru = values['kaikki-ru']
  const kaikkiRu =
    ru === undefined
      ? undefined
      : await resolveSource(ru === 'default' ? KAIKKI_RU_URL : ru, {
          ...dl,
          homepage: 'https://kaikki.org/dictionary/Russian/',
        })
  if (freedict === undefined) log('Note: no --freedict given; FreeDict translations are not merged.')
  if (kaikkiRu === undefined)
    log(
      'Note: no --kaikki-ru given; Russian answers will only match exactly (no forms, aspect pairs or typos).',
    )
  const db = createDb(databaseUrl)
  try {
    await runMigrations(db)
    const s = await rebuildDictionary(db.pool, { kaikkiEn, freedict, kaikkiRu, log })
    log(
      `Done in ${s.seconds} s: ${n(s.entries)} Kaikki entries, ${n(s.senses)} senses, ` +
        `${n(s.translations)} Russian translations, ${n(s.forms)} English form links.`,
    )
    if (s.freedict)
      log(
        `FreeDict: ${n(s.freedict.addedTranslations)} translations added, ${n(s.freedict.newSenses)} new senses, ` +
          `${n(s.freedict.newEntries)} new headwords.`,
      )
    if (kaikkiRu) log(`Russian: ${n(s.ruForms)} form links and aspect pairs.`)
    log(
      `Lexicons: ${n(s.lexicon.en)} English, ${n(s.lexicon.ru)} Russian words. ` +
        `Database size ${(s.bytes / 1e6).toFixed(0)} MB.`,
    )
    return 0
  } finally {
    await db.close()
  }
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error('Dictionary import failed:', err instanceof Error ? err.message : err)
    if (err instanceof Error && /ECONNREFUSED/.test(String(err.stack)))
      console.error('Is PostgreSQL running? Try "pnpm db:up".')
    process.exit(1)
  },
)
