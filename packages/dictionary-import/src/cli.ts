import { parseArgs } from 'node:util'
import { createDb, runMigrations } from '@el/db'
import { rebuildDictionary } from './rebuild.js'
import { KAIKKI_EN_URL, resolveSource } from './source-file.js'

// `pnpm dict:import --kaikki-en <file|url> [--refresh]` (ARCHITECTURE §6). Phase 2b adds FreeDict and Kaikki Russian.
const USAGE = `Usage: pnpm dict:import --kaikki-en <file|url|default> [--refresh]

  --kaikki-en  Kaikki English JSONL (.jsonl or .jsonl.gz), a URL, or "default" for
               ${KAIKKI_EN_URL}
  --refresh    download again even if the file is already in data/dictionaries/`

const log = (m: string) => console.log(m)

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      'kaikki-en': { type: 'string' },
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
  const source = await resolveSource(kaikki === 'default' ? KAIKKI_EN_URL : kaikki, {
    refresh: values.refresh,
    log,
  })
  const db = createDb(databaseUrl)
  try {
    await runMigrations(db)
    const stats = await rebuildDictionary(db.pool, { kaikkiEn: source, log })
    log(
      `Done in ${stats.seconds} s: ${stats.entries.toLocaleString('en')} entries, ` +
        `${stats.senses.toLocaleString('en')} senses, ${stats.translations.toLocaleString('en')} Russian translations, ` +
        `${stats.forms.toLocaleString('en')} form links; database size ${(stats.bytes / 1e6).toFixed(0)} MB.`,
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
