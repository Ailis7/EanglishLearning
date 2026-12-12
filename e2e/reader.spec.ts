import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'

// Phase 4 acceptance (IMPLEMENTATION_PLAN): every PDF fixture behaves as specified; select word → popup →
// add new → add existing; drag multi-word; reload keeps the current PDF.
const fixture = (name: string) => fileURLToPath(new URL(`./.fixtures/pdf/${name}`, import.meta.url))

test.beforeEach(async ({ request }) => {
  await request.post('/api/test/reset')
})

async function open(page: Page, name: string) {
  await page.goto('/')
  await page.getByTestId('pdf-file-input').setInputFiles(fixture(name))
}

async function expectOpen(page: Page, pages: number) {
  await expect(page.getByTestId('page-count')).toHaveText(`/ ${pages}`)
}

/** Waits until the text layer of a page has spans. */
async function textLayer(page: Page, pageNumber: number) {
  const layer = page.locator(`[data-page="${pageNumber}"] .textLayer span[data-i]`).first()
  await layer.waitFor()
}

/** Screen box of the nth occurrence of `word` in a page's text layer. */
async function wordBox(page: Page, pageNumber: number, word: string, nth = 0) {
  await textLayer(page, pageNumber)
  const box = await page.evaluate(
    ({ pageNumber, word, nth }) => {
      let seen = 0
      for (const span of document.querySelectorAll(`[data-page="${pageNumber}"] .textLayer span[data-i]`)) {
        const node = span.firstChild
        const text = node?.textContent ?? ''
        let at = text.indexOf(word)
        while (at !== -1) {
          if (seen++ === nth) {
            span.scrollIntoView({ block: 'center' })
            const range = document.createRange()
            range.setStart(node!, at)
            range.setEnd(node!, at + word.length)
            const r = range.getBoundingClientRect()
            return { x: r.left, y: r.top, width: r.width, height: r.height }
          }
          at = text.indexOf(word, at + 1)
        }
      }
      return null
    },
    { pageNumber, word, nth },
  )
  if (!box) throw new Error(`"${word}" not found on page ${pageNumber}`)
  return box
}

async function doubleClickWord(page: Page, pageNumber: number, word: string, nth = 0) {
  const b = await wordBox(page, pageNumber, word, nth)
  await page.mouse.dblclick(b.x + b.width / 2, b.y + b.height / 2)
}

/** Mouse drag from the start of one word to the end of another (same page). */
async function drag(page: Page, pageNumber: number, from: string, to: string) {
  const a = await wordBox(page, pageNumber, from)
  const b = await wordBox(page, pageNumber, to)
  await page.mouse.move(a.x + 1, a.y + a.height / 2)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 5 })
  await page.mouse.move(b.x + b.width - 1, b.y + b.height / 2, { steps: 2 })
  await page.mouse.up()
}

const popup = (page: Page) => page.getByTestId('translation-popup')

async function occurrences(page: Page) {
  const words = await (await page.request.get('/api/words?limit=50')).json()
  const out: { text: string; pageNumber: number; contextSentence: string; selected: string }[] = []
  for (const w of words.items) {
    const detail = await (await page.request.get(`/api/words/${w.id}`)).json()
    for (const o of detail.occurrences.items)
      out.push({
        text: w.text,
        pageNumber: o.pageNumber,
        contextSentence: o.contextSentence,
        selected: o.contextSentence.slice(o.selectionStart, o.selectionEnd),
      })
  }
  return out
}

test('simple PDF: double-click → popup → add new → add existing; reload keeps the current PDF', async ({
  page,
}) => {
  // Privacy (ARCHITECTURE §7): the file never leaves the browser; only its metadata is sent.
  const bodies: string[] = []
  page.on('request', (r) => {
    const body = r.postData()
    if (body !== null) bodies.push(body)
  })
  await open(page, 'simple.pdf')
  await expectOpen(page, 2)
  await expect(page.getByTestId('pdf-word-count')).toHaveText('0 words from this PDF')

  await doubleClickWord(page, 1, 'considered')
  await expect(popup(page).getByTestId('popup-headword')).toHaveText('consider')
  await expect(popup(page)).toContainText('(from “considered”)')
  await expect(popup(page).getByTestId('popup-lines')).toContainText('рассма́тривать')
  const latency = Number(await popup(page).getAttribute('data-latency-ms'))
  expect(latency).toBeLessThan(300)
  await popup(page).getByTestId('popup-add').click()
  await expect(popup(page).getByTestId('popup-saved')).toContainText('Added ✓')
  await expect(page.getByTestId('pdf-word-count')).toHaveText('1 word from this PDF')

  // Same spot again: recognised, not duplicated (BR-OCC-02). Keyboard: A adds.
  await page.keyboard.press('Escape')
  await expect(popup(page)).toHaveCount(0)
  await doubleClickWord(page, 1, 'considered')
  await expect(popup(page).getByTestId('popup-in-vocabulary')).toContainText('In vocabulary as consider')
  await page.keyboard.press('a')
  await expect(popup(page).getByTestId('popup-saved')).toContainText('this spot was saved before')

  // Another spot (page 2): occurrence saved on the existing word.
  await page.keyboard.press('Escape')
  await doubleClickWord(page, 2, 'consider')
  await expect(popup(page).getByTestId('popup-headword')).toHaveText('consider')
  await popup(page).getByTestId('popup-add').click()
  await expect(popup(page).getByTestId('popup-saved')).toContainText(
    'Already in vocabulary — occurrence saved',
  )

  expect(await occurrences(page)).toEqual([
    {
      text: 'consider',
      pageNumber: 2,
      contextSentence: 'Nobody would consider the colour of the door.',
      selected: 'consider',
    },
    {
      text: 'consider',
      pageNumber: 1,
      contextSentence: 'Anna considered the offer for a long time.',
      selected: 'considered',
    },
  ])

  expect(bodies.some((x) => x.includes('%PDF'))).toBe(false)
  expect(Object.keys(JSON.parse(bodies[0]!)).sort()).toEqual([
    'fileName',
    'fileSize',
    'pageCount',
    'pdfFingerprint',
  ])

  // Reload: the file must be reopened, but the current PDF is kept (BR-OCC-04).
  await page.reload()
  await expect(page.getByTestId('pdf-reopen')).toContainText('Reopen simple.pdf to continue reading')
  await page.goto('/vocabulary')
  await page.getByTestId('from-current-pdf').check()
  await expect(page.getByTestId('word-row')).toHaveCount(1)
  // Reopening the same file keeps its reading session and counter.
  await open(page, 'simple.pdf')
  await expect(page.getByTestId('pdf-word-count')).toHaveText('1 word from this PDF')
  await page.getByRole('button', { name: 'Close PDF' }).click()
  await expect(page.getByTestId('pdf-reopen')).toHaveCount(0)
  await page.goto('/vocabulary')
  await expect(page.getByTestId('from-current-pdf')).toHaveCount(0)
})

test('drag selects expressions; the popup expands; pre-checks need no lookup', async ({ page }) => {
  await open(page, 'simple.pdf')
  await expectOpen(page, 2)

  await drag(page, 1, 'give', 'up')
  await expect(popup(page).getByTestId('popup-headword')).toHaveText('give up')
  await popup(page).getByRole('button', { name: 'More ▾' }).click()
  await expect(popup(page).getByTestId('popup-expanded')).toBeVisible()
  await page.keyboard.press('Escape')

  // Phrase lemma: "looked forward to" → "look forward to".
  await drag(page, 1, 'looked', 'forward to')
  await expect(popup(page).getByTestId('popup-headword')).toHaveText('look forward to')
  await popup(page).getByTestId('popup-add').click()
  await expect(popup(page).getByTestId('popup-saved')).toContainText('Added ✓')
  await page.keyboard.press('Escape')

  // Too long (more than 8 words): no server call.
  await drag(page, 1, 'Anna', 'house')
  await expect(popup(page).getByTestId('popup-precheck')).toHaveText(/Selection too long/)
  await page.keyboard.press('Escape')

  // Not in the dictionary: saved with an own translation.
  await doubleClickWord(page, 1, 'Anna')
  await expect(popup(page)).toContainText('Not in dictionary.')
  await popup(page).getByLabel('Your translation').fill('Анна')
  await popup(page).getByTestId('popup-add').click()
  await expect(popup(page).getByTestId('popup-saved')).toContainText('Added ✓')

  const occ = await occurrences(page)
  expect(occ.find((o) => o.text === 'look forward to')).toMatchObject({
    selected: 'looked forward to',
    contextSentence: 'They looked forward to a calm evening.',
  })
  expect(occ.find((o) => o.text === 'Anna')).toMatchObject({ pageNumber: 1, selected: 'Anna' })
})

test('hyphenated line breaks are joined (BR-OCC-06)', async ({ page }) => {
  await open(page, 'hyphenated.pdf')
  await expectOpen(page, 1)
  await doubleClickWord(page, 1, 'con')
  await expect(popup(page).getByTestId('popup-headword')).toHaveText('consider')
  await expect(popup(page)).toContainText('(from “considered”)')
  await popup(page).getByTestId('popup-add').click()
  await expect(popup(page).getByTestId('popup-saved')).toContainText('Added ✓')
  expect(await occurrences(page)).toEqual([
    {
      text: 'consider',
      pageNumber: 1,
      contextSentence: 'The committee considered the new claim at the meeting.',
      selected: 'considered',
    },
  ])
})

test('ligatures and soft hyphens', async ({ page }) => {
  await open(page, 'ligatures.pdf')
  await expectOpen(page, 1)
  await doubleClickWord(page, 1, 'sidered')
  await expect(popup(page).getByTestId('popup-headword')).toHaveText('consider')
  await popup(page).getByTestId('popup-add').click()
  await expect(popup(page).getByTestId('popup-saved')).toContainText('Added ✓')
  expect((await occurrences(page))[0]).toMatchObject({
    contextSentence: 'The first flight was a considered risk.',
    selected: 'considered',
  })
})

test('header and footer lines are not part of the sentence', async ({ page }) => {
  await open(page, 'header-footer.pdf')
  await expectOpen(page, 3)
  await doubleClickWord(page, 2, 'claim')
  await expect(popup(page).getByTestId('popup-headword')).toHaveText('claim')
  await popup(page).getByTestId('popup-add').click()
  await expect(popup(page).getByTestId('popup-saved')).toContainText('Added ✓')
  expect(await occurrences(page)).toEqual([
    {
      text: 'claim',
      pageNumber: 2,
      contextSentence: 'Nobody wanted to claim the old boat on the beach.',
      selected: 'claim',
    },
  ])
  // A page number is nothing to look up.
  await page.keyboard.press('Escape')
  await doubleClickWord(page, 3, '3', 0)
  await expect(popup(page).getByTestId('popup-precheck')).toHaveText('Nothing to look up')
})

test('two columns: the sentence follows the column', async ({ page }) => {
  await open(page, 'two-column.pdf')
  await expectOpen(page, 1)
  await doubleClickWord(page, 1, 'claim')
  await popup(page).getByTestId('popup-add').click()
  await expect(popup(page).getByTestId('popup-saved')).toContainText('Added ✓')
  expect((await occurrences(page))[0]).toMatchObject({
    contextSentence: 'A second idea in the right column: we consider the claim carefully.',
    selected: 'claim',
  })
})

test('rotated page: selection works', async ({ page }) => {
  await open(page, 'rotated.pdf')
  await expectOpen(page, 1)
  await doubleClickWord(page, 1, 'teacher')
  await expect(popup(page).getByTestId('popup-headword')).toHaveText('teacher')
  await popup(page).getByTestId('popup-add').click()
  await expect(popup(page).getByTestId('popup-saved')).toContainText('Added ✓')
  expect((await occurrences(page))[0]).toMatchObject({
    contextSentence: 'The teacher will consider it later.',
  })
})

test('pages without text: per-page notice; banner when the first pages have none', async ({ page }) => {
  await open(page, 'scanned-cover.pdf')
  await expectOpen(page, 2)
  await expect(page.locator('[data-page="1"]').getByTestId('page-no-text')).toBeVisible()
  await textLayer(page, 2)
  await expect(page.locator('[data-page="2"]').getByTestId('page-no-text')).toHaveCount(0)
  await expect(page.getByTestId('no-text-banner')).toHaveCount(0)

  await page.getByRole('button', { name: 'Open another' }).click()
  await page.getByTestId('pdf-file-input').setInputFiles(fixture('scanned-only.pdf'))
  await expectOpen(page, 6)
  await expect(page.getByTestId('no-text-banner')).toContainText('Scanned PDFs (OCR) are not supported')
})

test('password-protected and corrupted files', async ({ page }) => {
  await open(page, 'password.pdf')
  const form = page.getByTestId('pdf-password')
  await expect(form).toContainText('password.pdf is protected with a password')
  await form.getByLabel('PDF password').fill('wrong')
  await form.getByRole('button', { name: 'Open' }).click()
  await expect(page.getByTestId('pdf-password')).toContainText('Wrong password')
  await page.getByLabel('PDF password').fill('secret')
  await page.getByRole('button', { name: 'Open' }).click()
  await expectOpen(page, 1)
  await doubleClickWord(page, 1, 'claim')
  await expect(popup(page).getByTestId('popup-headword')).toHaveText('claim')

  await page.getByRole('button', { name: 'Close PDF' }).click()
  await page.getByTestId('pdf-file-input').setInputFiles(fixture('corrupted.pdf'))
  await expect(page.getByTestId('pdf-invalid')).toContainText("Can't open this file")
})

test('500-page file: lazy pages, go to page, capture on a far page; cross-page selection is cut', async ({
  page,
}) => {
  await open(page, 'large-500.pdf')
  await expectOpen(page, 500)
  await page.getByLabel('Page').fill('250')
  await page.getByLabel('Page').press('Enter')
  await doubleClickWord(page, 250, 'teacher')
  await expect(popup(page).getByTestId('popup-headword')).toHaveText('teacher')
  await popup(page).getByTestId('popup-add').click()
  await expect(popup(page).getByTestId('popup-saved')).toContainText('Added ✓')
  expect((await occurrences(page))[0]).toMatchObject({ pageNumber: 250, selected: 'teacher' })
  // Only pages near the viewport have a canvas with pixels.
  const rendered = await page.evaluate(
    () =>
      [...document.querySelectorAll('[data-page] canvas')].filter((c) => (c as HTMLCanvasElement).width > 0)
        .length,
  )
  expect(rendered).toBeLessThan(15)

  // BR-OCC-07: a selection from page 250 into page 251 is cut at the end of page 250.
  await page.keyboard.press('Escape')
  await textLayer(page, 251)
  await page.evaluate(() => {
    const spans = (n: number) => [...document.querySelectorAll(`[data-page="${n}"] .textLayer span[data-i]`)]
    const from = spans(250).find((s) => s.textContent?.includes('simple'))!.firstChild!
    const to = spans(251)[0]!.firstChild!
    const range = document.createRange()
    range.setStart(from, from.textContent!.indexOf('simple'))
    range.setEnd(to, 4)
    const sel = window.getSelection()!
    sel.removeAllRanges()
    sel.addRange(range)
    from.parentElement!.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
  })
  await expect(popup(page)).toContainText('simple')
  await expect(popup(page)).not.toContainText('This')
})
