/**
 * Page text map (ADR-0008, BR-OCC-05/06): turns PDF.js text items into clean page text and maps every
 * character position of every item to a position in that text, so a DOM selection in the text layer can be
 * turned into offsets of the clean text.
 *
 * Clean text: end-of-line hyphenation joined, line ends → spaces, soft hyphens and zero-width characters removed,
 * typographic ligatures expanded, whitespace collapsed. Paragraphs (large vertical gaps) are separated by "\n".
 * Repeated header/footer lines and page numbers become paragraphs of their own, so they never become part of a
 * context sentence.
 *
 * Pure functions (no DOM, no PDF.js): unit-tested in apps/web/tests/reader-text-map.test.ts.
 */

export interface TextItem {
  str: string
  hasEOL: boolean
  /** Baseline position in PDF user space (`transform[4]`, `transform[5]`); y grows upwards. */
  x: number
  y: number
  /** Font height in user space. */
  height: number
}

export interface PageTextMap {
  text: string
  /** `offsets[i][c]` = position in `text` of the boundary before character `c` of item `i` (length `str.length + 1`). */
  offsets: Int32Array[]
  /** Positions in `text` where an end-of-line hyphen was removed and two line parts were joined. */
  joins: number[]
  /** The page has at least one non-space character. */
  hasText: boolean
}

/** Share of the page height at the top and the bottom where headers and footers live. */
const BAND = 0.08
/** A vertical gap above this many line heights starts a new paragraph. */
const PARAGRAPH_GAP = 1.75

const LIGATURES: Record<string, string> = {
  ﬀ: 'ff',
  ﬁ: 'fi',
  ﬂ: 'fl',
  ﬃ: 'ffi',
  ﬄ: 'ffl',
  ﬅ: 'st',
  ﬆ: 'st',
}
const SOFT_HYPHEN = '\u00AD'
const DROPPED = /[\u200B-\u200D\u2060\uFEFF]/
const SPACE = /\s/
const LINE_END_HYPHEN = /\p{L}[-\u2010\u00AD]$/u
const PAGE_NUMBER = /^(?:page\s+)?(?:\d{1,4}|[ivxlcdm]{1,7})(?:\s*(?:of|\/)\s*\d{1,4})?$/i

interface Line {
  items: number[]
  y: number
  height: number
  text: string
}

function groupLines(items: readonly TextItem[]): Line[] {
  const lines: Line[] = []
  let current: Line | null = null
  items.forEach((item, i) => {
    const visible = item.str.trim() !== ''
    // PDF.js usually marks line ends with hasEOL; a jump in the baseline without it also starts a new line.
    if (
      current &&
      visible &&
      current.text.trim() !== '' &&
      Math.abs(item.y - current.y) > 0.5 * Math.max(current.height, item.height, 1)
    )
      current = null
    if (!current) {
      current = { items: [], y: item.y, height: item.height, text: '' }
      lines.push(current)
    }
    current.items.push(i)
    current.text += item.str
    if (visible && current.text.trim() === item.str.trim()) {
      // The first visible item defines the line's position (leading empty EOL items carry no position).
      current.y = item.y
      current.height = item.height
    }
    current.height = Math.max(current.height, visible ? item.height : 0)
    if (item.hasEOL) current = null
  })
  return lines.filter((l) => l.text.trim() !== '' || l.items.length > 0)
}

function lineKey(text: string): string {
  return text.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim()
}

function inBand(line: Line, pageHeight: number): boolean {
  return line.y > pageHeight * (1 - BAND) || line.y < pageHeight * BAND
}

/** Keys of the lines in the header/footer bands; pass the keys of neighbouring pages to `buildPageTextMap`. */
export function bandLineKeys(items: readonly TextItem[], pageHeight: number): Set<string> {
  const keys = new Set<string>()
  for (const line of groupLines(items)) {
    const key = lineKey(line.text)
    if (key !== '' && inBand(line, pageHeight)) keys.add(key)
  }
  return keys
}

/** BR-OCC-05: a header/footer line is a page number, or a band line that repeats on a neighbouring page. */
function isHeaderFooter(line: Line, pageHeight: number, neighbourKeys: ReadonlySet<string>): boolean {
  if (!inBand(line, pageHeight)) return false
  const text = line.text.replace(/\s+/g, ' ').trim()
  if (text === '') return false
  return PAGE_NUMBER.test(text.replace(/^[-–—\s]+|[-–—\s]+$/g, '')) || neighbourKeys.has(lineKey(text))
}

export function buildPageTextMap(
  items: readonly TextItem[],
  opts: { pageHeight: number; neighbourBandKeys?: ReadonlySet<string> },
): PageTextMap {
  const neighbourKeys = opts.neighbourBandKeys ?? new Set<string>()
  const offsets = items.map((it) => new Int32Array(it.str.length + 1))
  const joins: number[] = []
  let out = ''
  let hasText = false

  const lines = groupLines(items)
  const excluded = lines.map((l) => isHeaderFooter(l, opts.pageHeight, neighbourKeys))

  const lastChar = () => out[out.length - 1]
  const space = () => {
    if (out !== '' && lastChar() !== ' ' && lastChar() !== '\n') out += ' '
  }
  const paragraph = () => {
    while (lastChar() === ' ') out = out.slice(0, -1)
    if (out !== '' && lastChar() !== '\n') out += '\n'
  }
  /** Removes trailing characters and moves boundaries of this line that pointed past the end. */
  const trimTo = (length: number, line: Line) => {
    out = out.slice(0, length)
    for (const i of line.items) {
      const o = offsets[i]!
      for (let c = 0; c < o.length; c++) if (o[c]! > length) o[c] = length
    }
  }

  lines.forEach((line, li) => {
    const prev = lines[li - 1]
    if (excluded[li] || (prev && excluded[li - 1])) paragraph()
    else if (prev && prev.y - line.y > PARAGRAPH_GAP * Math.max(prev.height, line.height, 1)) paragraph()

    for (const i of line.items) {
      const str = items[i]!.str
      const o = offsets[i]!
      for (let c = 0; c < str.length; c++) {
        o[c] = out.length
        const ch = str[c]!
        if (ch === SOFT_HYPHEN) {
          // Kept for now only at the very end of a line (a possible join point); removed elsewhere.
          if (str.slice(c + 1).trim() === '' && line.items[line.items.length - 1] === i) out += ch
        } else if (DROPPED.test(ch)) {
          // zero-width characters carry nothing
        } else if (SPACE.test(ch)) {
          space()
        } else {
          out += LIGATURES[ch] ?? ch
          hasText = true
        }
      }
      o[str.length] = out.length
    }

    // End of line: join a hyphenated word with the next line, otherwise a line end is a space.
    let end = out.length
    while (end > 0 && out[end - 1] === ' ') end--
    if (end < out.length) trimTo(end, line)
    const next = lines[li + 1]
    const nextText = next?.text.trimStart() ?? ''
    const sameParagraph =
      next !== undefined &&
      !excluded[li] &&
      !excluded[li + 1] &&
      !(line.y - next.y > PARAGRAPH_GAP * Math.max(line.height, next.height, 1))
    if (sameParagraph && LINE_END_HYPHEN.test(out.slice(-2)) && /^\p{Ll}/u.test(nextText)) {
      trimTo(out.length - 1, line)
      joins.push(out.length)
    } else {
      if (lastChar() === SOFT_HYPHEN) trimTo(out.length - 1, line)
      space()
    }
  })
  // Trailing separators carry no text.
  let end = out.length
  while (end > 0 && (out[end - 1] === ' ' || out[end - 1] === '\n')) end--
  if (end < out.length) {
    out = out.slice(0, end)
    for (const o of offsets) for (let c = 0; c < o.length; c++) if (o[c]! > end) o[c] = end
  }
  return { text: out, offsets, joins, hasText }
}

const WORD_CHAR = /[\p{L}\p{N}]/u
const INNER_CHAR = /[\p{L}\p{N}'’-]/u

/**
 * Turns a raw selection range of the clean text into the text to look up: surrounding spaces and punctuation are
 * trimmed, and a selection touching a joined end-of-line hyphen grows to the whole joined word (BR-OCC-06).
 */
export function refineSelection(
  map: PageTextMap,
  start: number,
  end: number,
): { start: number; end: number } {
  const t = map.text
  let s = Math.max(0, Math.min(start, end))
  let e = Math.min(t.length, Math.max(start, end))
  for (const j of map.joins) {
    let ws = j
    let we = j
    while (ws > 0 && INNER_CHAR.test(t[ws - 1]!)) ws--
    while (we < t.length && INNER_CHAR.test(t[we]!)) we++
    if (s <= we && e >= ws && s < e) {
      s = Math.min(s, ws)
      e = Math.max(e, we)
    }
  }
  while (s < e && !WORD_CHAR.test(t[s]!)) s++
  while (e > s && !WORD_CHAR.test(t[e - 1]!)) e--
  return { start: s, end: e }
}
