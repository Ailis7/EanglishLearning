<script setup lang="ts">
import type { AddWordResponse } from '@el/contracts'
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import type { Capture } from '~/utils/reader/capture'
import type { PdfDocument } from '~/utils/reader/pdf'
import { contextSentence, precheckSelection } from '~/utils/reader/sentence'
import { refineSelection } from '~/utils/reader/text-map'
import PdfPage from './PdfPage.vue'
import TranslationPopup from './TranslationPopup.vue'

/**
 * Continuous vertical scroll over lazily rendered pages (UI_SPEC §2). A mouse selection in a text layer is mapped
 * to the page text map: text, page number, context sentence and offsets (BR-OCC-01/05/06/07).
 */
const props = defineProps<{ doc: PdfDocument; scale: number; readingSessionId: number | null }>()
const emit = defineEmits<{ saved: [result: AddWordResponse] }>()

const reader = useReader()
const scroller = ref<HTMLElement | null>(null)
const content = ref<HTMLElement | null>(null)
const base = ref({ width: 612, height: 792 })
const capture = shallowRef<Capture | null>(null)
const pageNumbers = ref<number[]>([])
let captureSeq = 0

async function init() {
  capture.value = null
  pageNumbers.value = Array.from({ length: props.doc.numPages }, (_, i) => i + 1)
  const first = await props.doc.getPage(1)
  const vp = first.getViewport({ scale: 1 })
  base.value = { width: vp.width, height: vp.height }
}

function pageElement(n: number): HTMLElement | null {
  return content.value?.querySelector<HTMLElement>(`[data-page="${n}"]`) ?? null
}

/** Scrolls to a page (toolbar page input). */
function goTo(n: number) {
  pageElement(n)?.scrollIntoView({ block: 'start' })
}

/** Fit width: the zoom at which page 1 fills the viewer width. */
function fitWidthScale(): number {
  const width = (scroller.value?.clientWidth ?? 800) - 32
  return width / base.value.width
}

defineExpose({ goTo, fitWidthScale })

function onScroll() {
  const s = scroller.value
  if (!s) return
  const middle = s.scrollTop + s.clientHeight / 3
  let current = 1
  for (const el of content.value?.querySelectorAll<HTMLElement>('[data-page]') ?? []) {
    if (el.offsetTop <= middle) current = Number(el.dataset.page)
    else break
  }
  reader.currentPage.value = current
}

/** Character position of a range boundary inside a text span (the span itself or its text node). */
function boundary(span: HTMLElement, container: Node, offset: number, isStart: boolean): number {
  const length = span.textContent?.length ?? 0
  if (container === span) return offset === 0 ? 0 : length
  if (span.contains(container)) return Math.min(offset, length)
  return isStart ? 0 : length
}

async function onMouseUp(e: MouseEvent) {
  // Clicks inside the popup keep the current capture.
  if ((e.target as HTMLElement | null)?.closest('[data-testid="translation-popup"]')) return
  // Let the browser finish the selection (double-click selects the word on the second press).
  await new Promise((r) => setTimeout(r, 0))
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return
  const range = selection.getRangeAt(0)
  const startedAt = performance.now()
  const startEl =
    range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement
  let pageEl = startEl?.closest<HTMLElement>('[data-page]') ?? null
  const spansOf = (p: HTMLElement) =>
    [...p.querySelectorAll<HTMLElement>('.textLayer span[data-i]')].filter((s) => range.intersectsNode(s))
  if (!pageEl || !content.value?.contains(pageEl)) {
    // The drag started outside a page (margin): use the first page the range touches.
    pageEl =
      [...(content.value?.querySelectorAll<HTMLElement>('[data-page]') ?? [])].find(
        (p) => spansOf(p).length,
      ) ?? null
  }
  if (!pageEl) return
  // BR-OCC-07: a selection over two pages is cut to the page where it starts.
  const spans = spansOf(pageEl)
  const first = spans[0]
  const last = spans[spans.length - 1]
  if (!first || !last) return
  const pageNumber = Number(pageEl.dataset.page)
  const mySeq = ++captureSeq
  const map = await reader.textMap(pageNumber)
  if (mySeq !== captureSeq) return
  const firstIdx = Number(first.dataset.i)
  const lastIdx = Number(last.dataset.i)
  const rawStart =
    map.offsets[firstIdx]?.[boundary(first, range.startContainer, range.startOffset, true)] ?? 0
  const rawEnd = map.offsets[lastIdx]?.[boundary(last, range.endContainer, range.endOffset, false)] ?? 0
  const sel = refineSelection(map, rawStart, rawEnd)
  const context = sel.start < sel.end ? contextSentence(map.text, sel.start, sel.end) : null
  // The text to look up is exactly the selection inside the stored sentence (cut at a paragraph end).
  const selectedText = context
    ? context.sentence.slice(context.selectionStart, context.selectionEnd)
    : map.text.slice(sel.start, sel.end)

  // Anchor the popup under the selection on the start page, in the content box's coordinates.
  const pageRect = pageEl.getBoundingClientRect()
  const anchor =
    [...range.getClientRects()]
      .filter((r) => r.width > 0 && r.top >= pageRect.top - 2 && r.bottom <= pageRect.bottom + 2)
      .at(-1) ?? first.getBoundingClientRect()
  const box = content.value!.getBoundingClientRect()
  const left = Math.max(8, Math.min(anchor.left - box.left, box.width - 428))
  capture.value = {
    pageNumber,
    selectedText: selectedText || selection.toString().trim(),
    context,
    precheck: precheckSelection(selectedText),
    top: anchor.bottom - box.top + 6,
    left,
    startedAt,
  }
}

function onMouseDown(e: MouseEvent) {
  // PDF.js viewer behaviour: while selecting, the end-of-content element covers the layer (see main.css).
  const layer = (e.target as HTMLElement | null)?.closest('.textLayer')
  layer?.classList.add('selecting')
}
function onPointerUp() {
  for (const l of content.value?.querySelectorAll('.textLayer.selecting') ?? [])
    l.classList.remove('selecting')
}

function closePopup() {
  captureSeq++
  capture.value = null
}

watch(() => props.doc, init)
onMounted(() => {
  void init()
  document.addEventListener('pointerup', onPointerUp)
})
onBeforeUnmount(() => document.removeEventListener('pointerup', onPointerUp))
</script>

<template>
  <div
    ref="scroller"
    class="h-[calc(100vh-11rem)] overflow-auto rounded bg-slate-200 p-4 dark:bg-slate-800"
    data-testid="pdf-viewer"
    @scroll.passive="onScroll"
  >
    <div ref="content" class="relative" @mouseup="onMouseUp" @mousedown="onMouseDown">
      <PdfPage
        v-for="n in pageNumbers"
        :key="`${n}`"
        :doc="doc"
        :page-number="n"
        :scale="scale"
        :base-width="base.width"
        :base-height="base.height"
        :root="scroller"
      />
      <TranslationPopup
        v-if="capture"
        :capture="capture"
        :reading-session-id="readingSessionId"
        @close="closePopup"
        @saved="emit('saved', $event)"
      />
    </div>
  </div>
</template>
