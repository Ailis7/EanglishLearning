import { once } from 'node:events'
import type pg from 'pg'
import { from as copyFrom } from 'pg-copy-streams'

// PostgreSQL COPY text format helpers (https://www.postgresql.org/docs/current/sql-copy.html, "Text Format").

/** PostgreSQL text cannot hold U+0000 and lone surrogates break UTF-8: NUL is dropped, surrogates become U+FFFD. */
export function cleanString(value: string): string {
  return value.replaceAll('\u0000', '').toWellFormed()
}

export function copyText(value: string | null): string {
  if (value === null) return '\\N'
  return cleanString(value)
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t')
}

/** text[] literal, escaped for COPY. */
export function copyArray(values: readonly string[]): string {
  const literal = `{${values.map((v) => `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`).join(',')}}`
  return copyText(literal)
}

export function copyJson(value: unknown): string {
  return copyText(JSON.stringify(value, (_key, v: unknown) => (typeof v === 'string' ? cleanString(v) : v)))
}

export function copyRow(fields: (string | number)[]): string {
  return `${fields.join('\t')}\n`
}

const FLUSH_BYTES = 1 << 20

/** Buffered COPY … FROM STDIN writer with backpressure. */
export class CopyWriter {
  private buffer: string[] = []
  private released = false
  private size = 0
  rows = 0

  private constructor(
    private readonly client: pg.PoolClient,
    private readonly stream: NodeJS.WritableStream,
  ) {}

  static async open(pool: pg.Pool, sql: string): Promise<CopyWriter> {
    const client = await pool.connect()
    const stream = client.query(copyFrom(sql))
    return new CopyWriter(client, stream)
  }

  async write(line: string): Promise<void> {
    this.buffer.push(line)
    this.size += line.length
    this.rows++
    if (this.size >= FLUSH_BYTES) await this.flush()
  }

  private async flush(): Promise<void> {
    if (this.size === 0) return
    const chunk = this.buffer.join('')
    this.buffer = []
    this.size = 0
    if (!this.stream.write(chunk)) await once(this.stream, 'drain')
  }

  async close(): Promise<void> {
    try {
      await this.flush()
      const done = once(this.stream, 'finish')
      this.stream.end()
      await done
    } finally {
      this.released = true
      this.client.release()
    }
  }

  /** Releases the connection after an error; the COPY is aborted by destroying the client. */
  abort(err: Error): void {
    if (this.released) return
    this.released = true
    // The destroyed connection makes the COPY stream fail; that error is expected here.
    this.stream.on('error', () => undefined)
    this.client.release(err)
  }
}
