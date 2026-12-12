<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { loadPdfJs, type PdfDocument } from '~/utils/reader/pdf'

/**
 * One PDF page: canvas + PDF.js text layer, rendered only while the page is near the viewport (lazy pages,
 * ADR-0008). Text spans get `data-i` = their text item index, which the selection code maps to the page text map.
 */
const props = defineProps<{
  doc: PdfDocument
  pageNumber: number
  scale: number
  /** Unscaled size used until the page itself is loaded. */
  baseWidth: number
  baseHeight: number
  root: HTMLElement | null
}>()

const { pageText } = useReader()
const el = ref<HTMLElement | null>(null)
const canvas = ref<HTMLCanvasElement | null>(null)
const layer = ref<HTMLElement | null>(null)
const size = ref<{ width: number; height: number } | null>(null)
const noText = ref(false)
const failed = ref(false)
let near = false
/** Scale of the finished or running render (0 = none), so repeated observer callbacks do not restart it. */
let renderedScale = 0
let renderTask: { cancel: () => void; promise: Promise<unknown> } | null = null
let textLayer: { cancel: () => void } | null = null
let generation = 0
let observer: IntersectionObserver | null = null

async function render() {
  const myGeneration = ++generation
  cancelTasks()
  const scale = props.scale
  renderedScale = scale
  try {
    const lib = await loadPdfJs()
    const page = await props.doc.getPage(props.pageNumber)
    if (myGeneration !== generation) return
    const viewport = page.getViewport({ scale })
    size.value = { width: viewport.width / scale, height: viewport.height / scale }
    const c = canvas.value
    const l = layer.value
    if (!c || !l) return
    const ratio = window.devicePixelRatio || 1
    c.width = Math.floor(viewport.width * ratio)
    c.height = Math.floor(viewport.height * ratio)
    const ctx = c.getContext('2d')
    if (!ctx) return
    const task = page.render({
      canvas: c,
      canvasContext: ctx,
      viewport,
      transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0],
    })
    renderTask = task
    await task.promise
    if (renderTask === task) renderTask = null
    const text = await pageText(props.pageNumber)
    if (myGeneration !== generation) return
    noText.value = !text.items.some((it: { str: string }) => it.str.trim() !== '')
    l.replaceChildren()
    const tl = new lib.TextLayer({
      textContentSource: text.content as never,
      container: l,
      viewport,
    })
    textLayer = tl
    await tl.render()
    if (textLayer === tl) textLayer = null
    if (myGeneration !== generation) return
    tl.textDivs.forEach((div, i) => (div.dataset.i = String(i)))
    // As in the PDF.js viewer: an element after the text keeps drag selections from jumping (see main.css).
    const end = document.createElement('div')
    end.className = 'endOfContent'
    l.append(end)
    failed.value = false
  } catch (err) {
    if ((err as { name?: string }).name === 'RenderingCancelledException') return
    if (myGeneration === generation) {
      failed.value = true
      renderedScale = 0
    }
  }
}

function cancelTasks() {
  renderTask?.cancel()
  renderTask = null
  textLayer?.cancel()
  textLayer = null
}

function release() {
  generation++
  cancelTasks()
  renderedScale = 0
  if (canvas.value) {
    canvas.value.width = 0
    canvas.value.height = 0
  }
  layer.value?.replaceChildren()
  // Frees the page's decoded resources in the worker while it is far from the viewport (500-page files).
  props.doc
    .getPage(props.pageNumber)
    .then((p) => p.cleanup())
    .catch(() => undefined)
}

onMounted(() => {
  observer = new IntersectionObserver(
    ([entry]) => {
      near = entry?.isIntersecting ?? false
      if (near && renderedScale !== props.scale) void render()
      else if (!near && renderedScale !== 0) release()
    },
    { root: props.root, rootMargin: '150% 0px' },
  )
  if (el.value) observer.observe(el.value)
})

watch(
  () => props.scale,
  () => {
    if (near) void render()
    else renderedScale = 0
  },
)

onBeforeUnmount(() => {
  observer?.disconnect()
  release()
})

defineExpose({ el })
</script>

<template>
  <div
    ref="el"
    class="pdf-page relative mx-auto mb-4 bg-white shadow"
    :data-page="pageNumber"
    :style="{
      width: `${(size?.width ?? baseWidth) * scale}px`,
      height: `${(size?.height ?? baseHeight) * scale}px`,
      '--total-scale-factor': String(scale),
    }"
  >
    <canvas ref="canvas" width="0" height="0" class="absolute inset-0 h-full w-full" aria-hidden="true" />
    <div ref="layer" class="textLayer" />
    <p
      v-if="noText"
      class="absolute top-2 left-2 rounded bg-amber-100 px-2 py-1 text-xs text-amber-900"
      data-testid="page-no-text"
    >
      No selectable text on this page
    </p>
    <p v-if="failed" class="absolute top-2 left-2 rounded bg-red-100 px-2 py-1 text-xs text-red-900">
      This page could not be displayed
    </p>
  </div>
</template>
