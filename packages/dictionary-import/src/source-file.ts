import { createWriteStream } from 'node:fs'
import { mkdir, rename, stat, utimes } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { SourceFile } from './rebuild.js'

/** Dictionary downloads are kept here (git-ignored, AGENTS.md §3). */
export const DATA_DIR = resolve('data/dictionaries')

export const KAIKKI_EN_URL = 'https://kaikki.org/dictionary/English/kaikki.org-dictionary-English.jsonl.gz'

const isoDate = (d: Date) => d.toISOString().slice(0, 10)

/**
 * Resolves `file|url` to a local file. A URL is downloaded once into data/dictionaries/ and reused afterwards
 * (pass `refresh` to download again). The version is the server's Last-Modified date or the file's date.
 */
export async function resolveSource(
  location: string,
  opts: { refresh?: boolean; log?: (m: string) => void } = {},
): Promise<SourceFile> {
  const log = opts.log ?? (() => undefined)
  if (!/^https?:\/\//i.test(location)) {
    const path = resolve(location)
    const info = await stat(path)
    return {
      path,
      version: `file date ${isoDate(info.mtime)}`,
      sourceUrl: 'https://kaikki.org/dictionary/English/',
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
