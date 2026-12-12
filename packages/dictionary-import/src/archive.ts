import { createReadStream } from 'node:fs'
import { open } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { Readable } from 'node:stream'
import { createGunzip } from 'node:zlib'

// Input decoding for dictionary files: gzip (Kaikki), xz-compressed tar (FreeDict `.src.tar.xz`) or plain files.
// xz has no decoder in Node, so a small WebAssembly decoder (xz-decompress, MIT, no dependencies) is used; this keeps
// the import independent of a system `tar`/`xz` on Windows.

const require = createRequire(import.meta.url)
const { XzReadableStream } = require('xz-decompress') as {
  XzReadableStream: new (s: ReadableStream<Uint8Array>) => ReadableStream<Uint8Array>
}

type Format = 'gzip' | 'xz' | 'plain'

async function sniff(path: string): Promise<Format> {
  const fh = await open(path, 'r')
  try {
    const magic = Buffer.alloc(6)
    await fh.read(magic, 0, 6, 0)
    if (magic[0] === 0x1f && magic[1] === 0x8b) return 'gzip'
    if (magic.equals(Buffer.from([0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00]))) return 'xz'
    return 'plain'
  } finally {
    await fh.close()
  }
}

/** A byte stream of the file, decompressed when it is gzip or xz. */
export async function openInput(path: string): Promise<AsyncIterable<Uint8Array>> {
  const format = await sniff(path)
  const raw = createReadStream(path)
  if (format === 'gzip') return raw.pipe(createGunzip())
  if (format === 'xz') return new XzReadableStream(Readable.toWeb(raw) as ReadableStream<Uint8Array>)
  return raw
}

const BLOCK = 512

function headerString(h: Uint8Array, offset: number, length: number): string {
  const slice = h.subarray(offset, offset + length)
  const end = slice.indexOf(0)
  return Buffer.from(end >= 0 ? slice.subarray(0, end) : slice).toString('utf8')
}

/**
 * Streams the content of the first regular file in a tar archive whose name matches `wanted`. If the input is not a
 * tar archive (a plain or compressed `.tei`), the input itself is passed through.
 */
export async function* tarMember(
  input: AsyncIterable<Uint8Array>,
  wanted: (name: string) => boolean,
): AsyncGenerator<Uint8Array> {
  let buf: Uint8Array = new Uint8Array(0)
  const it = input[Symbol.asyncIterator]()
  let done = false
  const fill = async (n: number): Promise<boolean> => {
    while (buf.length < n && !done) {
      const r = await it.next()
      if (r.done) done = true
      else buf = concat(buf, r.value)
    }
    return buf.length >= n
  }

  try {
    await fill(BLOCK)
    const isTar = buf.length >= BLOCK && headerString(buf, 257, 5) === 'ustar'
    if (!isTar) {
      if (buf.length > 0) yield buf
      for (let r = await it.next(); !r.done; r = await it.next()) yield r.value
      return
    }

    let longName: string | null = null
    for (;;) {
      if (!(await fill(BLOCK))) break
      const header = buf.subarray(0, BLOCK)
      buf = buf.subarray(BLOCK)
      if (header.every((b) => b === 0)) break
      const size = parseInt(headerString(header, 124, 12).trim() || '0', 8)
      const type = String.fromCharCode(header[156] ?? 0)
      const prefix = headerString(header, 345, 155)
      let name =
        longName ?? (prefix ? `${prefix}/${headerString(header, 0, 100)}` : headerString(header, 0, 100))
      longName = null
      const padded = Math.ceil(size / BLOCK) * BLOCK

      if (type === 'L' || type === 'x') {
        // GNU long name or pax header: read it, use its path for the next member.
        await fill(padded)
        const data = Buffer.from(buf.subarray(0, size)).toString('utf8')
        buf = buf.subarray(padded)
        if (type === 'L') longName = data.replace(/\0+$/, '')
        else {
          const m = /\d+ path=([^\n]*)\n/.exec(data)
          if (m) longName = m[1] ?? null
        }
        continue
      }
      name = name.replace(/^\.\//, '')
      const regular = type === '0' || type === '\0'
      let remaining = size
      const take = regular && wanted(name)
      while (remaining > 0) {
        if (buf.length === 0 && !(await fill(1))) throw new Error('Truncated tar archive.')
        const n = Math.min(remaining, buf.length)
        if (take) yield buf.slice(0, n)
        buf = buf.subarray(n)
        remaining -= n
      }
      if (take) return
      const pad = padded - size
      await fill(pad)
      buf = buf.subarray(pad)
    }
    throw new Error('No matching file in the tar archive.')
  } finally {
    // Closes the file and the decoder when the member was found early or the consumer stopped.
    await it.return?.()
  }
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  if (a.length === 0) return b
  const out = new Uint8Array(a.length + b.length)
  out.set(a)
  out.set(b, a.length)
  return out
}

/** Decodes UTF-8 chunks to strings (multi-byte characters may span chunks). */
export async function* utf8(chunks: AsyncIterable<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder('utf-8')
  for await (const c of chunks) yield decoder.decode(c, { stream: true })
  const rest = decoder.decode()
  if (rest) yield rest
}
