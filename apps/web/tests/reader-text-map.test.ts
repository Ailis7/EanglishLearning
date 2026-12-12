import { describe, expect, it } from 'vitest'
import {
  bandLineKeys,
  buildPageTextMap,
  refineSelection,
  type PageTextMap,
  type TextItem,
} from '~/utils/reader/text-map'
import { contextSentence, precheckSelection } from '~/utils/reader/sentence'

// Phase 4: page text map and sentence extraction (BR-OCC-05/06/07, BR-NORM-08, BR-DICT-02).
const H = 800

/** Items of lines: each line is a list of item strings; baseline y goes down by `step`. */
function page(lines: (string | string[])[], opts: { top?: number; step?: number; height?: number } = {}) {
  const items: TextItem[] = []
  let y = opts.top ?? 700
  for (const line of lines) {
    const parts = Array.isArray(line) ? line : [line]
    parts.forEach((str, i) =>
      items.push({ str, hasEOL: i === parts.length - 1, x: 72 + i * 50, y, height: opts.height ?? 12 }),
    )
    y -= opts.step ?? 14
  }
  return items
}

/** Maps (item, char) to the clean text like the DOM layer does. */
const at = (map: PageTextMap, item: number, char: number) => map.offsets[item]![char]!

function selectIn(items: TextItem[], map: PageTextMap, word: string, item?: number) {
  const i = item ?? items.findIndex((it) => it.str.includes(word))
  const c = items[i]!.str.indexOf(word)
  return refineSelection(map, at(map, i, c), at(map, i, c + word.length))
}

describe('buildPageTextMap', () => {
  it('joins lines with spaces and maps every item position', () => {
    const items = page(['She considered the', 'offer carefully.'])
    const map = buildPageTextMap(items, { pageHeight: H })
    expect(map.text).toBe('She considered the offer carefully.')
    expect(map.hasText).toBe(true)
    const sel = selectIn(items, map, 'offer')
    expect(map.text.slice(sel.start, sel.end)).toBe('offer')
    expect(at(map, 0, 0)).toBe(0)
    expect(at(map, 1, 16)).toBe(map.text.length)
  })

  it('joins an end-of-line hyphen and extends a partial selection to the joined word (BR-OCC-06)', () => {
    const items = page(['We con-', 'sider the offer. A well-', 'Known fact.'])
    const map = buildPageTextMap(items, { pageHeight: H })
    // A hyphen before an upper-case continuation is kept (well-Known); a line end before lower case is joined.
    expect(map.text).toBe('We consider the offer. A well- Known fact.')
    expect(map.joins).toEqual([6])
    for (const part of ['con', 'con-']) {
      const sel = selectIn(items, map, part, 0)
      expect(map.text.slice(sel.start, sel.end)).toBe('consider')
    }
    const second = selectIn(items, map, 'sider', 1)
    expect(map.text.slice(second.start, second.end)).toBe('consider')
    // A drag from "We" to "sider" includes the joined word whole.
    const drag = refineSelection(map, at(map, 0, 0), at(map, 1, 5))
    expect(map.text.slice(drag.start, drag.end)).toBe('We consider')
  })

  it('a selection that only touches a joined word does not grow into it', () => {
    const items = page(['We con-', 'sider, then go.'])
    const map = buildPageTextMap(items, { pageHeight: H })
    expect(map.text).toBe('We consider, then go.')
    const s = map.text.indexOf(',')
    const sel = refineSelection(map, s, s + 6)
    expect(map.text.slice(sel.start, sel.end)).toBe('then')
    const before = refineSelection(map, 0, 3)
    expect(map.text.slice(before.start, before.end)).toBe('We')
  })

  it('handles soft hyphens, ligatures and zero-width characters', () => {
    const items = page(['The e\uFB03cient work\u00AD', 'ers re\u00ADad the \uFB01le.\u200B'])
    const map = buildPageTextMap(items, { pageHeight: H })
    expect(map.text).toBe('The efficient workers read the file.')
    const sel = selectIn(items, map, 'e\uFB03cient')
    expect(map.text.slice(sel.start, sel.end)).toBe('efficient')
    const file = selectIn(items, map, '\uFB01le')
    expect(map.text.slice(file.start, file.end)).toBe('file')
    const work = selectIn(items, map, 'work', 0)
    expect(map.text.slice(work.start, work.end)).toBe('workers')
  })

  it('a selection over several items (multi-span) maps to one range', () => {
    const items = page([
      ['She ', 'looked ', 'forward'],
      ['to ', 'the trip.'],
    ])
    const map = buildPageTextMap(items, { pageHeight: H })
    expect(map.text).toBe('She looked forward to the trip.')
    const sel = refineSelection(map, at(map, 1, 0), at(map, 3, 2))
    expect(map.text.slice(sel.start, sel.end)).toBe('looked forward to')
  })

  it('separates paragraphs on large vertical gaps', () => {
    const items = [...page(['Chapter One'], { top: 700 }), ...page(['It was late.'], { top: 650 })]
    const map = buildPageTextMap(items, { pageHeight: H })
    expect(map.text).toBe('Chapter One\nIt was late.')
  })

  it('starts a new line on a baseline jump without hasEOL; collapses whitespace', () => {
    const items: TextItem[] = [
      { str: 'First   line', hasEOL: false, x: 72, y: 700, height: 12 },
      { str: 'second line.', hasEOL: false, x: 72, y: 686, height: 12 },
    ]
    expect(buildPageTextMap(items, { pageHeight: H }).text).toBe('First line second line.')
  })

  it('puts page numbers and repeated header/footer lines into their own paragraphs (BR-OCC-05)', () => {
    const body = (n: number) => [
      ...page([`The Long Book — Chapter ${n}`], { top: 770 }),
      ...page(['The end of the sentence is', 'here.'], { top: 700 }),
      ...page([String(n)], { top: 30 }),
    ]
    const prev = bandLineKeys(body(11), H)
    const items = body(12)
    const map = buildPageTextMap(items, { pageHeight: H, neighbourBandKeys: prev })
    expect(map.text).toBe('The Long Book — Chapter 12\nThe end of the sentence is here.\n12')
    const sel = selectIn(items, map, 'end')
    expect(contextSentence(map.text, sel.start, sel.end)?.sentence).toBe('The end of the sentence is here.')
    // Without the neighbour the header is ordinary text; the page number is still recognised.
    const alone = buildPageTextMap(items, { pageHeight: H })
    expect(alone.text.endsWith('here.\n12')).toBe(true)
    expect(alone.text.startsWith('The Long Book — Chapter 12 The end')).toBe(false) // gap → paragraph anyway
  })

  it('a page without text reports hasText false', () => {
    const map = buildPageTextMap(page(['   ', '']), { pageHeight: H })
    expect(map).toMatchObject({ text: '', hasText: false })
  })
})

describe('contextSentence', () => {
  const sentenceOf = (text: string, word: string, nth = 0) => {
    let s = -1
    for (let i = 0; i <= nth; i++) s = text.indexOf(word, s + 1)
    return contextSentence(text, s, s + word.length)
  }

  it('returns the sentence with offsets; sentenceStart only at the start', () => {
    const text = 'It rained. She considered the offer carefully. Then she left.'
    const r = sentenceOf(text, 'considered')!
    expect(r.sentence).toBe('She considered the offer carefully.')
    expect(r.sentence.slice(r.selectionStart, r.selectionEnd)).toBe('considered')
    expect(r.sentenceStart).toBe(false)
    expect(sentenceOf(text, 'She')!.sentenceStart).toBe(true)
    expect(sentenceOf('“March came,” he said.', 'March')!.sentenceStart).toBe(true)
  })

  it('does not split after abbreviations and initials', () => {
    const text = 'Mr. Smith met Dr. Jones, e.g. at noon. J. R. Tolkien wrote books, etc. and more. Next one.'
    expect(sentenceOf(text, 'Smith')!.sentence).toBe('Mr. Smith met Dr. Jones, e.g. at noon.')
    expect(sentenceOf(text, 'Tolkien')!.sentence).toBe('J. R. Tolkien wrote books, etc. and more.')
    expect(sentenceOf(text, 'Next')!.sentence).toBe('Next one.')
  })

  it('a selection over two sentences takes both; one over a paragraph end is cut', () => {
    const text = 'One two. Three four.\nFive six.'
    const both = contextSentence(text, 4, 14)!
    expect(both.sentence).toBe('One two. Three four.')
    expect(both.sentence.slice(both.selectionStart, both.selectionEnd)).toBe('two. Three')
    const cut = contextSentence(text, 15, 25)!
    expect(cut.sentence).toBe('Three four.')
    expect(cut.sentence.slice(cut.selectionStart, cut.selectionEnd)).toBe('four.')
  })

  it('truncates long sentences to 300 characters around the selection at word boundaries', () => {
    const words = Array.from({ length: 300 }, (_, i) => `w${i}`)
    words[150] = 'target'
    const text = words.join(' ') + '.'
    const r = sentenceOf(text, 'target')!
    expect(r.sentence.length).toBeLessThanOrEqual(300)
    expect(r.sentence.startsWith('…')).toBe(true)
    expect(r.sentence.endsWith('…')).toBe(true)
    expect(r.sentence.slice(r.selectionStart, r.selectionEnd)).toBe('target')
    // Cut at word boundaries: the inner text is whole words of the original.
    expect(text).toContain(` ${r.sentence.slice(1, -1)} `)
    // Selection near the start: only the end is cut.
    const early = sentenceOf(text, 'w3')!
    expect(early.sentence.startsWith('w0 ')).toBe(true)
    expect(early.sentence.endsWith('…')).toBe(true)
    expect(early.sentence.slice(early.selectionStart, early.selectionEnd)).toBe('w3')
  })

  it('offsets are UTF-16 indexes into the NFC sentence (BR-NORM-08)', () => {
    const text = 'For 𝑥 the café is near. We consider it.'
    const r = sentenceOf(text, 'near')!
    expect(r.sentence).toBe('For 𝑥 the café is near.')
    expect(r.sentence.slice(r.selectionStart, r.selectionEnd)).toBe('near')
  })

  it('a combining mark at the selection edge stays with its letter; offsets match the NFC sentence', () => {
    const text = 'The cafe\u0301 is near.'
    const s = text.indexOf('cafe')
    const r = contextSentence(text, s, s + 4)! // the selection ends before the combining accent
    expect(r.sentence).toBe('The café is near.')
    expect(r.sentence.slice(r.selectionStart, r.selectionEnd)).toBe('café')
    expect(r.sentence.normalize('NFC')).toBe(r.sentence)
  })

  it('a selection longer than the budget keeps its start', () => {
    const text = 'x '.repeat(200) + 'y'.repeat(50) + ' end.'
    const s = text.indexOf('y')
    const r = contextSentence(text, s, s + 50, 40)!
    expect(r.sentence.length).toBeLessThanOrEqual(40)
    expect(r.selectionEnd).toBeLessThanOrEqual(r.sentence.length)
    expect(r.sentence.slice(r.selectionStart, r.selectionEnd)).toMatch(/^y+$/)
  })

  it('rejects empty and out-of-range selections', () => {
    expect(contextSentence('abc', 2, 2)).toBeNull()
    expect(contextSentence('abc', 0, 9)).toBeNull()
    expect(contextSentence('ab\ncd', 2, 3)).toBeNull()
  })
})

describe('precheckSelection (BR-DICT-02)', () => {
  it.each([
    ['consider', 'ok'],
    ['  look forward to ', 'ok'],
    ['123', 'empty'],
    ['—', 'empty'],
    ['', 'empty'],
    ['привет', 'not_english'],
    ['the привет', 'not_english'],
    ['раз два три четыре пять шесть семь восемь девять', 'too_long'],
    ['Straße', 'ok'],
    ['one two three four five six seven eight nine', 'too_long'],
    ['x'.repeat(81), 'too_long'],
  ])('%s → %s', (text, expected) => {
    expect(precheckSelection(text)).toBe(expected)
  })
})
