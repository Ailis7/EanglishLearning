import type { ContextSentence, PrecheckResult } from './sentence'

/** A selection captured in the reader, ready for the translation popup. */
export interface Capture {
  pageNumber: number
  /** The refined selection (hyphenation joined), as it appears in `context.sentence`. */
  selectedText: string
  context: ContextSentence | null
  precheck: PrecheckResult
  /** Popup position inside the viewer's content box (px). */
  top: number
  left: number
  /** `performance.now()` at mouseup, for the popup latency measurement (IMPLEMENTATION_PLAN Phase 4). */
  startedAt: number
}
