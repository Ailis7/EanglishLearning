/**
 * Generates the PDF fixtures of IMPLEMENTATION_PLAN Phase 4 (licence-free text written for this project).
 * Run: `pnpm fixtures:pdf [dir]` (default `e2e/.fixtures/pdf`). The e2e global setup calls it too.
 */
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  beginText,
  degrees,
  endText,
  moveText,
  PDFDocument,
  PDFHexString,
  PDFName,
  rgb,
  setFontAndSize,
  showText,
  StandardFonts,
  type PDFFont,
  type PDFPage,
} from 'pdf-lib'

const W = 612
const H = 792
const SIZE = 12
const LEADING = 16

// Fixed metadata: generated files are byte-for-byte reproducible (stable PDF.js fingerprints).
const FIXED_DATE = new Date('2026-01-01T00:00:00Z')

async function newDoc(title: string): Promise<PDFDocument> {
  const doc = await PDFDocument.create({ updateMetadata: false })
  doc.setTitle(title)
  doc.setCreationDate(FIXED_DATE)
  doc.setModificationDate(FIXED_DATE)
  return doc
}

/** Draws lines top-down; each line is one text-show operation (one PDF.js text item). */
function lines(page: PDFPage, font: PDFFont, text: string[], x: number, top: number, size = SIZE): number {
  let y = top
  for (const line of text) {
    if (line !== '') page.drawText(line, { x, y, size, font })
    y -= line === '' ? LEADING * 1.5 : LEADING
  }
  return y
}

export const SIMPLE_TEXT = [
  'Chapter One',
  '',
  'Anna considered the offer for a long time. She had a claim to the old house,',
  'but she did not want to give up her quiet life in the city.',
  'By the way, the teacher said the surroundings of the village were beautiful.',
  'Mr. Brown, e.g. the well-known painter, came in March with his students.',
  'They looked forward to a calm evening.',
]

async function simple(): Promise<Uint8Array> {
  const doc = await newDoc('Simple fixture')
  const font = await doc.embedFont(StandardFonts.TimesRoman)
  const p1 = doc.addPage([W, H])
  lines(p1, font, SIMPLE_TEXT, 72, 720)
  const p2 = doc.addPage([W, H])
  lines(p2, font, ['The second page. Nobody would consider the colour of the door.'], 72, 720)
  return doc.save()
}

async function twoColumn(): Promise<Uint8Array> {
  const doc = await newDoc('Two columns')
  const font = await doc.embedFont(StandardFonts.TimesRoman)
  const page = doc.addPage([W, H])
  // Left column first, then right column (content-stream order = reading order).
  lines(
    page,
    font,
    ['The left column starts', 'here. The teacher read', 'a book about the', 'surroundings of the'],
    50,
    720,
  )
  lines(
    page,
    font,
    ['lake. A second idea', 'in the right column: we', 'consider the claim', 'carefully.'],
    320,
    720,
  )
  return doc.save()
}

async function hyphenated(): Promise<Uint8Array> {
  const doc = await newDoc('Hyphenation')
  const font = await doc.embedFont(StandardFonts.TimesRoman)
  const page = doc.addPage([W, H])
  lines(
    page,
    font,
    ['The committee con-', 'sidered the new claim at the meet-', 'ing. Everyone agreed.'],
    72,
    720,
  )
  return doc.save()
}

/**
 * Ligatures and soft hyphens: a Type 1 standard font with a custom encoding (codes 1–3 → fi, fl, soft hyphen),
 * as typesetting programs write them.
 */
async function ligatures(): Promise<Uint8Array> {
  const doc = await newDoc('Ligatures')
  const page = doc.addPage([W, H])
  const fontRef = doc.context.register(
    doc.context.obj({
      Type: 'Font',
      Subtype: 'Type1',
      BaseFont: 'Times-Roman',
      Encoding: {
        Type: 'Encoding',
        BaseEncoding: 'WinAnsiEncoding',
        Differences: [1, PDFName.of('fi'), PDFName.of('fl'), PDFName.of('sfthyphen')],
      },
    }),
  )
  page.node.setFontDictionary(PDFName.of('FLig'), fontRef)
  const encode = (s: string) =>
    PDFHexString.of(
      [...s]
        // U+00AD inside a line → the invisible soft-hyphen glyph; "~" → WinAnsi 0xAD, the visible hyphen that
        // typesetters draw for a soft hyphen at a line break.
        .map((ch) =>
          ch === 'ﬁ' ? 1 : ch === 'ﬂ' ? 2 : ch === '\u00AD' ? 3 : ch === '~' ? 0xad : ch.charCodeAt(0),
        )
        .map((b) => b.toString(16).padStart(2, '0'))
        .join(''),
    )
  const text = ['The ﬁrst ﬂight was a con~', 'sidered risk. The ﬁnal re\u00ADport was ﬁled.']
  const ops = [beginText(), setFontAndSize('FLig', SIZE), moveText(72, 720)]
  text.forEach((line, i) => {
    if (i > 0) ops.push(moveText(0, -LEADING))
    ops.push(showText(encode(line)))
  })
  ops.push(endText())
  page.pushOperators(...ops)
  return doc.save()
}

export const HEADER = 'A Short Test Book'

async function headerFooter(): Promise<Uint8Array> {
  const doc = await newDoc('Header and footer')
  const font = await doc.embedFont(StandardFonts.TimesRoman)
  const bodies = [
    ['The first page tells a story about a', 'village near the sea.'],
    ['Nobody wanted to claim the old boat on', 'the beach.'],
    ['The third page ends the story.'],
  ]
  bodies.forEach((body, i) => {
    const page = doc.addPage([W, H])
    page.drawText(HEADER, { x: 72, y: 760, size: 10, font })
    // The body starts right under the header: without header detection both would form one sentence.
    lines(page, font, body, 72, 744)
    page.drawText(`Page ${i + 1} of ${bodies.length}`, { x: 280, y: 30, size: 10, font })
  })
  return doc.save()
}

async function rotated(): Promise<Uint8Array> {
  const doc = await newDoc('Rotated page')
  const font = await doc.embedFont(StandardFonts.TimesRoman)
  const page = doc.addPage([W, H])
  lines(page, font, ['This page is rotated. The teacher will consider it later.'], 72, 720)
  page.setRotation(degrees(90))
  return doc.save()
}

function drawPicture(page: PDFPage) {
  // Vector shapes only: a page that looks like a picture but has no text layer (like a scanned cover).
  page.drawRectangle({ x: 60, y: 60, width: W - 120, height: H - 120, color: rgb(0.85, 0.82, 0.75) })
  page.drawCircle({ x: W / 2, y: H / 2 + 80, size: 120, color: rgb(0.4, 0.5, 0.7) })
  page.drawRectangle({ x: 150, y: 160, width: W - 300, height: 60, color: rgb(0.3, 0.3, 0.3) })
}

async function scannedCover(): Promise<Uint8Array> {
  const doc = await newDoc('Scanned cover')
  const font = await doc.embedFont(StandardFonts.TimesRoman)
  drawPicture(doc.addPage([W, H]))
  lines(doc.addPage([W, H]), font, ['After the cover, the text begins. We consider it readable.'], 72, 720)
  return doc.save()
}

async function scannedOnly(): Promise<Uint8Array> {
  const doc = await newDoc('Scanned book')
  for (let i = 0; i < 6; i++) drawPicture(doc.addPage([W, H]))
  return doc.save()
}

async function large(pages = 500): Promise<Uint8Array> {
  const doc = await newDoc('Large file')
  const font = await doc.embedFont(StandardFonts.TimesRoman)
  for (let n = 1; n <= pages; n++) {
    const page = doc.addPage([W, H])
    lines(
      page,
      font,
      [
        `This is page ${n} of the large test file. The teacher would consider`,
        `every page carefully, and the claim on page ${n} is simple.`,
      ],
      72,
      720,
    )
    page.drawText(String(n), { x: 300, y: 30, size: 10, font })
  }
  return doc.save()
}

// ---------- password-protected file (Standard security handler, RC4 40-bit, revision 2) ----------

const PAD = Buffer.from('28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a', 'hex')

function rc4(key: Buffer, data: Buffer): Buffer {
  const s = Array.from({ length: 256 }, (_, i) => i)
  let j = 0
  for (let i = 0; i < 256; i++) {
    j = (j + s[i]! + key[i % key.length]!) & 255
    ;[s[i], s[j]] = [s[j]!, s[i]!]
  }
  const out = Buffer.alloc(data.length)
  let i = 0
  j = 0
  for (let k = 0; k < data.length; k++) {
    i = (i + 1) & 255
    j = (j + s[i]!) & 255
    ;[s[i], s[j]] = [s[j]!, s[i]!]
    out[k] = data[k]! ^ s[(s[i]! + s[j]!) & 255]!
  }
  return out
}

const md5 = (...parts: Buffer[]) => createHash('md5').update(Buffer.concat(parts)).digest()
const padded = (password: string) => Buffer.concat([Buffer.from(password, 'latin1'), PAD]).subarray(0, 32)

/** A hand-written one-page PDF encrypted with the user password (PDF 1.7 §7.6.3, algorithms 2, 3, 4). */
export function passwordProtected(userPassword = 'secret', ownerPassword = 'owner'): Uint8Array {
  const id = Buffer.from('0123456789abcdef0123456789abcdef', 'hex')
  const permissions = -4 // all permissions
  const p = Buffer.alloc(4)
  p.writeInt32LE(permissions)
  const o = rc4(md5(padded(ownerPassword)).subarray(0, 5), padded(userPassword))
  const key = md5(padded(userPassword), o, p, id).subarray(0, 5)
  const u = rc4(key, PAD)
  const objectKey = (num: number) =>
    md5(key, Buffer.from([num & 255, (num >> 8) & 255, (num >> 16) & 255, 0, 0])).subarray(0, 10)

  const content = Buffer.from(
    'BT /F1 12 Tf 72 720 Td (The secret page. We consider the claim private.) Tj ET',
    'latin1',
  )
  const stream = rc4(objectKey(4), content)
  const objects: Buffer[] = [
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),
    Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    Buffer.from(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>`,
    ),
    Buffer.concat([
      Buffer.from(`<< /Length ${stream.length} >>\nstream\n`),
      stream,
      Buffer.from('\nendstream'),
    ]),
    Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'),
    Buffer.from(
      `<< /Filter /Standard /V 1 /R 2 /O <${o.toString('hex')}> /U <${u.toString('hex')}> /P ${permissions} >>`,
    ),
  ]
  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n')]
  const offsets: number[] = []
  let length = chunks[0]!.length
  objects.forEach((body, i) => {
    offsets.push(length)
    const obj = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), body, Buffer.from('\nendobj\n')])
    chunks.push(obj)
    length += obj.length
  })
  const xref = [
    'xref',
    `0 ${objects.length + 1}`,
    '0000000000 65535 f ',
    ...offsets.map((off) => `${String(off).padStart(10, '0')} 00000 n `),
    'trailer',
    `<< /Size ${objects.length + 1} /Root 1 0 R /Encrypt 6 0 R /ID [<${id.toString('hex')}> <${id.toString('hex')}>] >>`,
    'startxref',
    String(length),
    '%%EOF',
    '',
  ].join('\n')
  chunks.push(Buffer.from(xref))
  return Buffer.concat(chunks)
}

function corrupted(): Uint8Array {
  // Looks like a PDF by name and header, but the body is broken.
  return Buffer.from(
    '%PDF-1.7\n1 0 obj << /Type /Catalog /Pages 2 0 R\n garbage without structure \u0000\u0001\n',
  )
}

export const PDF_FIXTURES = {
  'simple.pdf': simple,
  'two-column.pdf': twoColumn,
  'hyphenated.pdf': hyphenated,
  'ligatures.pdf': ligatures,
  'header-footer.pdf': headerFooter,
  'rotated.pdf': rotated,
  'scanned-cover.pdf': scannedCover,
  'scanned-only.pdf': scannedOnly,
  'password.pdf': async () => passwordProtected(),
  'corrupted.pdf': async () => corrupted(),
  'large-500.pdf': () => large(500),
} as const

export async function generatePdfFixtures(dir: string): Promise<string[]> {
  await mkdir(dir, { recursive: true })
  const written: string[] = []
  for (const [name, make] of Object.entries(PDF_FIXTURES)) {
    const path = join(dir, name)
    await writeFile(path, await make())
    written.push(path)
  }
  return written
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const dir = resolve(process.argv[2] ?? 'e2e/.fixtures/pdf')
  const files = await generatePdfFixtures(dir)
  console.log(`Wrote ${files.length} PDF fixtures to ${dir}`)
}
