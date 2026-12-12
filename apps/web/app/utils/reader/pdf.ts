/**
 * PDF.js loading (ADR-0008): the library and its worker are loaded on first use only, in the browser.
 * The worker URL comes from Vite (`?url`), so its version always matches the library (pinned exactly).
 */
import type * as PdfJs from 'pdfjs-dist'

export type PdfDocument = PdfJs.PDFDocumentProxy
export type PdfPage = PdfJs.PDFPageProxy
export type PdfJsModule = typeof PdfJs

let loading: Promise<PdfJsModule> | null = null

export function loadPdfJs(): Promise<PdfJsModule> {
  loading ??= (async () => {
    const [lib, worker] = await Promise.all([
      import('pdfjs-dist'),
      import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
    ])
    lib.GlobalWorkerOptions.workerSrc = worker.default
    return lib
  })()
  return loading
}

export type OpenResult =
  { kind: 'ok'; doc: PdfDocument } | { kind: 'password'; incorrect: boolean } | { kind: 'invalid' }

/** Opens a local file's bytes (the file is never uploaded, ARCHITECTURE §7). */
export async function openPdf(data: Uint8Array, password?: string): Promise<OpenResult> {
  const lib = await loadPdfJs()
  // PDF.js transfers the buffer to its worker; a copy keeps `data` usable for a retry with a password.
  const task = lib.getDocument({ data: data.slice(), password })
  try {
    return { kind: 'ok', doc: await task.promise }
  } catch (err) {
    // A retry (e.g. with a password) starts a new task, so this one and its worker are released.
    await task.destroy().catch(() => {})
    const e = err as { name?: string; code?: number }
    if (e.name === 'PasswordException')
      return { kind: 'password', incorrect: e.code === lib.PasswordResponses.INCORRECT_PASSWORD }
    return { kind: 'invalid' }
  }
}
