import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, rename, stat, utimes } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { SourceFile } from './rebuild.js'

/** Dictionary downloads are kept here (git-ignored, AGENTS.md §3). */
export const DATA_DIR = resolve('data/dictionaries')

export const KAIKKI_EN_URL = 'https://kaikki.org/dictionary/English/kaikki.org-dictionary-English.jsonl.gz'
export const KAIKKI_RU_URL = 'https://kaikki.org/dictionary/Russian/kaikki.org-dictionary-Russian.jsonl.gz'
/** FreeDict publishes one directory per release (YYYY.MM.DD) with a `.src.tar.xz` (TEI) and its SHA-512. */
export const FREEDICT_DIR_URL = 'https://download.freedict.org/dictionaries/eng-rus/'

const isoDate = (d: Date) => d.toISOString().slice(0, 10)

/**
 * Resolves `file|url` to a local file. A URL is downloaded once into data/dictionaries/ and reused afterwards
 * (pass `refresh` to download again). The version is the server's Last-Modified date or the file's date.
 */
export async function resolveSource(
  location: string,
  opts: { refresh?: boolean; log?: (m: string) => void; homepage?: string } = {},
): Promise<SourceFile> {
  const log = opts.log ?? (() => undefined)
  if (!/^https?:\/\//i.test(location)) {
    const path = resolve(location)
    const info = await stat(path)
    return {
      path,
      version: `file date ${isoDate(info.mtime)}`,
      sourceUrl: opts.homepage ?? 'https://kaikki.org/dictionary/English/',
    }
  }
  await mkdir(DATA_DIR, { recursive: true })
  const path = join(DATA_DIR, basename(new URL(location).pathname))
  const existing = await stat(path).catch(() => null)
  if (existing && !opts.refresh) {
    log(`Using the downloaded file ${path} (pass --refresh to download again).`)
    return { path, version: isoDate(existing.mtime), sourceUrl: location }
  }
  log(`Downloading ${location} …`)
  const res = await fetch(location)
  if (!res.ok || res.body === null) throw new Error(`Download failed: HTTP ${res.status} ${location}`)
  const total = Number(res.headers.get('content-length') ?? 0)
  const modified = res.headers.get('last-modified')
  let received = 0
  let nextReport = 0
  const body = Readable.fromWeb(res.body as import('node:stream/web').ReadableStream)
  body.on('data', (chunk: Buffer) => {
    received += chunk.length
    if (received >= nextReport) {
      const pct = total > 0 ? ` (${Math.floor((received / total) * 100)} %)` : ''
      log(`  ${(received / 1e6).toFixed(0)} MB${pct}`)
      nextReport += 50e6
    }
  })
  const part = `${path}.part`
  await pipeline(body, createWriteStream(part))
  await rename(part, path)
  // The file keeps the server's date, so a reused download reports the same version.
  const date = modified ? new Date(modified) : new Date()
  if (modified) await utimes(path, date, date)
  const version = isoDate(date)
  return { path, version, sourceUrl: location }
}

/**
 * `--freedict default`: the newest release in FREEDICT_DIR_URL. The archive is checked against the published SHA-512
 * (ARCHITECTURE §6) after every download and before a reused file is imported.
 */
export async function resolveFreeDict(
  location: string,
  opts: { refresh?: boolean; log?: (m: string) => void } = {},
): Promise<SourceFile> {
  if (location !== 'default') return resolveSource(location, { ...opts, homepage: FREEDICT_DIR_URL })
  const res = await fetch(FREEDICT_DIR_URL)
  if (!res.ok) throw new Error(`Cannot list FreeDict releases: HTTP ${res.status} ${FREEDICT_DIR_URL}`)
  const versions = [...(await res.text()).matchAll(/href="(\d{4}\.\d{2}\.\d{2})\/"/g)].map(
    (m) => m[1] as string,
  )
  const latest = versions.sort().at(-1)
  if (latest === undefined) throw new Error(`No FreeDict release found at ${FREEDICT_DIR_URL}`)
  const url = `${FREEDICT_DIR_URL}${latest}/freedict-eng-rus-${latest}.src.tar.xz`
  const file = await resolveSource(url, opts)
  await verifySha512(file.path, `${url}.sha512`, opts.log)
  return { ...file, version: latest }
}

async function verifySha512(path: string, shaUrl: string, log?: (m: string) => void): Promise<void> {
  const res = await fetch(shaUrl)
  if (!res.ok) throw new Error(`Download failed: HTTP ${res.status} ${shaUrl}`)
  const expected = await res.text()
  const want = expected.trim().split(/\s+/)[0]?.toLowerCase()
  const hash = createHash('sha512')
  await pipeline(createReadStream(path), hash)
  const got = hash.digest('hex')
  if (got !== want)
    throw new Error(
      `SHA-512 mismatch for ${path} (expected ${want}, got ${got}). Delete the file and import again.`,
    )
  log?.('  SHA-512 verified.')
}
