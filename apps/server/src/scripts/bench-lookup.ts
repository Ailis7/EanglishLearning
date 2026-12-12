import { readFile } from 'node:fs/promises'
import { createDb } from '@el/db'
import { lookup } from '../services/lookup.js'

// `pnpm bench:lookup [--rounds N]` (IMPLEMENTATION_PLAN Phase 2b): runs the fixed 200-query list against the
// imported dictionary, the same way GET /api/dictionary/lookup does, and prints latency percentiles.
// Acceptance: p95 < 150 ms on the owner's machine.
const QUERIES = new URL('../../bench/lookup-queries.txt', import.meta.url)
const TARGET_P95_MS = 150

function percentile(sorted: number[], p: number): number {
  const i = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)
  return sorted[Math.max(0, i)] ?? 0
}

async function main(): Promise<number> {
  const roundsArg = process.argv.indexOf('--rounds')
  const rounds = roundsArg > 0 ? Number(process.argv[roundsArg + 1]) : 3
  if (!Number.isInteger(rounds) || rounds < 1) {
    console.error('Usage: pnpm bench:lookup [--rounds N]  (N = positive integer, default 3)')
    return 1
  }
  const queries = (await readFile(QUERIES, 'utf8'))
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== '' && !l.startsWith('#'))
  const db = createDb(process.env.DATABASE_URL ?? 'postgres://el:el@127.0.0.1:5432/english_learning')
  try {
    // Warm-up round (connection pool, PostgreSQL caches); not measured.
    for (const q of queries) await lookup(db.pool, q, { sentenceStart: false })
    const times: number[] = []
    const perQuery = new Map<string, number>()
    let found = 0
    for (let r = 0; r < rounds; r++) {
      for (const q of queries) {
        const t = performance.now()
        const res = await lookup(db.pool, q, { sentenceStart: false })
        const ms = performance.now() - t
        times.push(ms)
        perQuery.set(q, Math.max(perQuery.get(q) ?? 0, ms))
        if (r === 0 && res.matches.length > 0) found++
      }
    }
    times.sort((a, b) => a - b)
    const f = (x: number) => `${x.toFixed(1)} ms`
    console.log(
      `${queries.length} queries × ${rounds} rounds; ${found} found, ${queries.length - found} not found.`,
    )
    console.log(
      `p50 ${f(percentile(times, 50))}, p95 ${f(percentile(times, 95))}, p99 ${f(percentile(times, 99))}, ` +
        `max ${f(times[times.length - 1] ?? 0)}`,
    )
    const slowest = [...perQuery.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)
    console.log(`Slowest: ${slowest.map(([q, ms]) => `${q} (${f(ms)})`).join(', ')}`)
    const p95 = percentile(times, 95)
    console.log(
      p95 < TARGET_P95_MS
        ? `OK: p95 below ${TARGET_P95_MS} ms.`
        : `SLOW: p95 is ${TARGET_P95_MS} ms or more.`,
    )
    return p95 < TARGET_P95_MS ? 0 : 1
  } finally {
    await db.close()
  }
}

process.exitCode = await main()
