import type { ReadingSession, Settings } from '@el/contracts'
import { ref, shallowRef } from 'vue'
import { openPdf, type PdfDocument } from '~/utils/reader/pdf'
import { bandLineKeys, buildPageTextMap, type PageTextMap, type TextItem } from '~/utils/reader/text-map'
import { ApiRequestError, useApi } from './useApi'

/**
 * Reader state (UI_SPEC §1–2). Module-level so the open PDF stays in memory while the user visits other screens.
 * The current PDF's reading session id is kept in sessionStorage (BR-OCC-04); the file itself never is.
 */
const STORAGE_KEY = 'el-current-pdf'
const ZOOM_MIN = 0.5
const ZOOM_MAX = 3

export type ReaderStatus = 'empty' | 'loading' | 'password' | 'invalid' | 'open'

interface PageText {
  /** The exact object given to PDF.js TextLayer: item i ↔ textDivs[i] ↔ map.offsets[i]. */
  content: { items: unknown[]; styles: unknown; lang: string | null }
  items: TextItem[]
  pageHeight: number
}

const status = ref<ReaderStatus>('empty')
const doc = shallowRef<PdfDocument | null>(null)
const fileName = ref('')
const session = ref<ReadingSession | null>(null)
const passwordIncorrect = ref(false)
const zoom = ref(1.25)
const currentPage = ref(1)
/** None of the first five pages has a text layer (UI_SPEC §2 banner). */
const noTextBanner = ref(false)
const error = ref('')

let pendingFile: { name: string; size: number; data: Uint8Array } | null = null
let pageTexts = new Map<number, Promise<PageText>>()
let textMaps = new Map<number, Promise<PageTextMap>>()
let restored: Promise<void> | null = null
let zoomLoaded = false
let openSeq = 0

function clampZoom(z: number) {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(z * 100) / 100))
}

async function destroyDoc() {
  const d = doc.value
  doc.value = null
  pageTexts = new Map()
  textMaps = new Map()
  if (d) await d.loadingTask.destroy().catch(() => undefined)
}

function pageText(n: number): Promise<PageText> {
  const d = doc.value
  if (!d) return Promise.reject(new Error('No PDF open'))
  let p = pageTexts.get(n)
  if (!p) {
    p = (async () => {
      const page = await d.getPage(n)
      const content = (await page.getTextContent()) as unknown as PageText['content']
      // Positions relative to the page box, so header/footer bands work for boxes not starting at 0.
      const [x0 = 0, y0 = 0, , y1 = 0] = page.view
      const items: TextItem[] = []
      for (const raw of content.items as {
        str?: string
        hasEOL?: boolean
        transform?: number[]
        height?: number
      }[]) {
        const t = raw.transform ?? [1, 0, 0, 1, 0, 0]
        items.push({
          str: raw.str ?? '',
          hasEOL: raw.hasEOL ?? false,
          x: (t[4] ?? 0) - x0,
          y: (t[5] ?? 0) - y0,
          height: raw.height || Math.hypot(t[2] ?? 0, t[3] ?? 0),
        })
      }
      return { content, items, pageHeight: Math.abs(y1 - y0) }
    })()
    pageTexts.set(n, p)
  }
  return p
}

export function useReader() {
  const api = useApi()

  async function loadDefaultZoom() {
    if (zoomLoaded) return
    zoomLoaded = true
    try {
      zoom.value = clampZoom((await api.get<Settings>('/api/settings')).reader.defaultZoom)
    } catch {
      // keep the built-in default
    }
  }

  /** Restores the current PDF after a page reload (BR-OCC-04). */
  function restore(): Promise<void> {
    restored ??= (async () => {
      const id = Number(sessionStorage.getItem(STORAGE_KEY))
      if (!Number.isInteger(id) || id <= 0 || session.value) return
      try {
        session.value = await api.get<ReadingSession>(`/api/reading-sessions/${id}`)
      } catch (e) {
        if (e instanceof ApiRequestError && e.problem.status === 404) sessionStorage.removeItem(STORAGE_KEY)
        else restored = null // a network error: try again next time
      }
    })()
    return restored
  }

  async function openFile(file: File) {
    const seq = ++openSeq
    await destroyDoc()
    error.value = ''
    noTextBanner.value = false
    status.value = 'loading'
    fileName.value = file.name
    const data = new Uint8Array(await file.arrayBuffer())
    if (seq !== openSeq) return
    pendingFile = { name: file.name, size: file.size, data }
    await tryOpen(seq)
  }

  async function submitPassword(password: string) {
    status.value = 'loading'
    await tryOpen(++openSeq, password)
  }

  /** `seq` guards every await: a newer open or "Close PDF" wins over this one. */
  async function tryOpen(seq: number, password?: string) {
    const file = pendingFile
    if (!file) return
    const stale = () => seq !== openSeq || pendingFile !== file
    await loadDefaultZoom()
    const result = await openPdf(file.data, password)
    if (stale()) {
      if (result.kind === 'ok') await result.doc.loadingTask.destroy()
      return
    }
    if (result.kind === 'password') {
      passwordIncorrect.value = result.incorrect
      status.value = 'password'
      return
    }
    if (result.kind === 'invalid') {
      status.value = 'invalid'
      pendingFile = null
      return
    }
    const opened = result.doc
    const fingerprint = opened.fingerprints[0] ?? ''
    let next: ReadingSession | null = null
    let failure = ''
    try {
      // BR-OCC-03: a reading session per opened PDF. Reopening the current PDF after a reload (same fingerprint,
      // page count and file name) keeps its session, so the current PDF stays the same.
      await restore()
      const current = session.value
      next =
        current &&
        current.pdfFingerprint === fingerprint &&
        current.pageCount === opened.numPages &&
        current.fileName === file.name.slice(0, 255)
          ? await api.get<ReadingSession>(`/api/reading-sessions/${current.id}`)
          : await api.post<ReadingSession>('/api/reading-sessions', {
              pdfFingerprint: fingerprint,
              fileName: file.name.slice(0, 255),
              pageCount: opened.numPages,
              fileSize: file.size,
            })
    } catch (e) {
      failure = `The PDF is open, but words can't be saved: ${e instanceof Error ? e.message : 'server error'}`
    }
    if (stale()) {
      await opened.loadingTask.destroy()
      return
    }
    pendingFile = null
    passwordIncorrect.value = false
    doc.value = opened
    currentPage.value = 1
    error.value = failure
    // Without a session nothing can be saved for this file; the previous PDF stops being current.
    session.value = next
    if (next) sessionStorage.setItem(STORAGE_KEY, String(next.id))
    else sessionStorage.removeItem(STORAGE_KEY)
    status.value = 'open'
    try {
      const first = Math.min(5, opened.numPages)
      const texts = await Promise.all(Array.from({ length: first }, (_, i) => pageText(i + 1)))
      if (doc.value === opened)
        noTextBanner.value = texts.every((t) => !t.items.some((it) => it.str.trim() !== ''))
    } catch {
      // the per-page notices still show
    }
  }

  async function refreshSession() {
    if (!session.value) return
    try {
      session.value = await api.get<ReadingSession>(`/api/reading-sessions/${session.value.id}`)
    } catch {
      // the counter stays as it was
    }
  }

  /** "Close PDF" (BR-OCC-04): forgets the current PDF. */
  async function close() {
    openSeq++
    pendingFile = null
    await destroyDoc()
    session.value = null
    sessionStorage.removeItem(STORAGE_KEY)
    status.value = 'empty'
    noTextBanner.value = false
    error.value = ''
    fileName.value = ''
  }

  /** Text map of a page, with header/footer detection against the neighbouring pages (BR-OCC-05). */
  function textMap(n: number): Promise<PageTextMap> {
    let p = textMaps.get(n)
    if (!p) {
      p = (async () => {
        const pages = doc.value?.numPages ?? 0
        const own = await pageText(n)
        const neighbours = await Promise.all(
          [n - 1, n + 1, n - 2, n + 2].filter((k) => k >= 1 && k <= pages).map((k) => pageText(k)),
        )
        const keys = new Set<string>()
        for (const nb of neighbours) for (const k of bandLineKeys(nb.items, nb.pageHeight)) keys.add(k)
        return buildPageTextMap(own.items, { pageHeight: own.pageHeight, neighbourBandKeys: keys })
      })()
      textMaps.set(n, p)
    }
    return p
  }

  return {
    status,
    doc,
    fileName,
    session,
    passwordIncorrect,
    zoom,
    currentPage,
    noTextBanner,
    error,
    restore,
    openFile,
    submitPassword,
    close,
    refreshSession,
    pageText,
    textMap,
    setZoom: (z: number) => (zoom.value = clampZoom(z)),
    ZOOM_MIN,
    ZOOM_MAX,
  }
}
