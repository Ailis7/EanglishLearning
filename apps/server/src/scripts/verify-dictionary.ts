import { readFile, writeFile } from 'node:fs/promises'
import type { LookupResponse } from '@el/contracts'
import { createDb } from '@el/db'
import { lookup } from '../services/lookup.js'

// `pnpm verify:dictionary [--update]` (ARCHITECTURE §6, IMPLEMENTATION_PLAN Phase 2a): looks up the sample words in
// the imported dictionary and compares a compact summary with the reviewed golden file.
const GOLDEN = new URL('../../golden/dictionary-lookup.txt', import.meta.url)
const SAMPLES = [
  'consider',
  'surroundings',
  'claim',
  'struggle',
  'overwhelming',
  'considered',
  'claims',
  'colour',
  'give up',
  'gave up',
  'look forward to',
  'take into account',
  'by the way',
  'recieve',
  'March',
  'color',
]
const MAX_TRANSLATIONS = 6

export function summarize(res: LookupResponse): string {
  const lines = [`## ${res.query}`]
  for (const m of res.matches) {
    const tags = m.formTags && m.formTags.length > 0 ? ` (${m.formTags.join(', ')})` : ''
    lines.push(`${m.matchType}: ${m.headword}${tags}`)
    for (const e of m.entries) {
      lines.push(`  ${e.pos}: ${e.senses.length} senses`)
      // Only senses with Russian translations, to keep the file reviewable.
      e.senses.forEach((s, i) => {
        if (s.translations.length === 0) return
        // Translations merged from FreeDict are marked, so the merge can be reviewed.
        const ru = s.translations.map((t) => (t.source === 'freedict-eng-rus' ? `${t.text} [FD]` : t.text))
        const shown = ru.slice(0, MAX_TRANSLATIONS).join(', ') + (ru.length > MAX_TRANSLATIONS ? ', …' : '')
        const label = s.gloss ?? `(${s.hint ?? 'no label'})`
        lines.push(`    ${i + 1}. ${label.length > 60 ? `${label.slice(0, 57)}...` : label} → ${shown}`)
      })
    }
  }
  if (res.matches.length === 0)
    lines.push(`not found; suggestions: ${res.suggestions.map((s) => s.headword).join(', ')}`)
  return lines.join('\n')
}

async function main(): Promise<number> {
  const update = process.argv.includes('--update')
  const db = createDb(process.env.DATABASE_URL ?? 'postgres://el:el@127.0.0.1:5432/english_learning')
  try {
    const parts: string[] = []
    for (const q of SAMPLES) parts.push(summarize(await lookup(db.pool, q, { sentenceStart: false })))
    const actual = `${parts.join('\n\n')}\n`
    if (update) {
      await writeFile(GOLDEN, actual)
      console.log(`Golden file updated: ${GOLDEN.pathname}`)
      return 0
    }
    const expected = await readFile(GOLDEN, 'utf8').catch(() => '')
    console.log(actual)
    if (actual === expected) {
      console.log('OK: lookup output matches the golden file.')
      return 0
    }
    console.error('MISMATCH: lookup output differs from the golden file (review, then run with --update).')
    return 1
  } finally {
    await db.close()
  }
}

process.exitCode = await main()
