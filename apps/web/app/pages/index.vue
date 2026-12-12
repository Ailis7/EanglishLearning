<script setup lang="ts">
import PdfViewer from '~/components/reader/PdfViewer.vue'

/** Reader (UI_SPEC §2): open a local PDF, read it, select words and save them with their context. */
const reader = useReader()
const { status, doc, session, fileName, zoom, currentPage, noTextBanner, passwordIncorrect, error } = reader
const fileInput = ref<HTMLInputElement | null>(null)
const viewer = ref<InstanceType<typeof PdfViewer> | null>(null)
const password = ref('')
const pageInput = ref('1')
const dragging = ref(false)

onMounted(() => void reader.restore())

watch(currentPage, (n) => (pageInput.value = String(n)))

function pick() {
  fileInput.value?.click()
}

async function onFile(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (file) await reader.openFile(file)
}

async function onDrop(e: DragEvent) {
  dragging.value = false
  const file = e.dataTransfer?.files[0]
  if (file) await reader.openFile(file)
}

async function submitPassword() {
  const pw = password.value
  password.value = ''
  await reader.submitPassword(pw)
}

function goToPage() {
  const n = Math.round(Number(pageInput.value))
  const total = doc.value?.numPages ?? 1
  if (!Number.isFinite(n) || n < 1 || n > total) {
    pageInput.value = String(currentPage.value)
    return
  }
  viewer.value?.goTo(n)
}

const wordsLabel = computed(() => {
  const n = session.value?.wordsInDocument ?? 0
  return `${n} ${n === 1 ? 'word' : 'words'} from this PDF`
})
</script>

<template>
  <section
    class="relative"
    @dragover.prevent="dragging = true"
    @dragleave.self="dragging = false"
    @drop.prevent="onDrop"
  >
    <input
      ref="fileInput"
      type="file"
      accept="application/pdf,.pdf"
      class="hidden"
      data-testid="pdf-file-input"
      @change="onFile"
    />

    <template v-if="status === 'open' && doc">
      <div class="mb-3 flex flex-wrap items-center gap-3 text-sm" data-testid="reader-toolbar">
        <span class="max-w-64 truncate font-medium" :title="fileName">{{ fileName }}</span>
        <form class="flex items-center gap-1" @submit.prevent="goToPage">
          <input
            v-model="pageInput"
            class="w-14 rounded border border-slate-300 px-1 py-0.5 text-right dark:border-slate-700 dark:bg-slate-900"
            aria-label="Page"
            inputmode="numeric"
            @blur="pageInput = String(currentPage)"
          />
          <span class="text-slate-500" data-testid="page-count">/ {{ doc.numPages }}</span>
        </form>
        <div class="flex items-center gap-1">
          <button
            class="rounded border border-slate-300 px-2 dark:border-slate-700"
            aria-label="Zoom out"
            @click="reader.setZoom(zoom - 0.25)"
          >
            −
          </button>
          <span class="w-12 text-center" data-testid="zoom">{{ Math.round(zoom * 100) }}%</span>
          <button
            class="rounded border border-slate-300 px-2 dark:border-slate-700"
            aria-label="Zoom in"
            @click="reader.setZoom(zoom + 0.25)"
          >
            +
          </button>
          <button
            class="rounded border border-slate-300 px-2 dark:border-slate-700"
            @click="reader.setZoom(viewer?.fitWidthScale() ?? zoom)"
          >
            Fit width
          </button>
        </div>
        <NuxtLink
          to="/vocabulary?pdf=current"
          class="text-slate-600 underline dark:text-slate-400"
          data-testid="pdf-word-count"
        >
          {{ wordsLabel }}
        </NuxtLink>
        <NuxtLink
          to="/practice?mode=current_pdf"
          class="rounded bg-slate-800 px-3 py-1 text-white dark:bg-slate-200 dark:text-slate-900"
        >
          Practice this PDF
        </NuxtLink>
        <button class="rounded border border-slate-300 px-2 py-0.5 dark:border-slate-700" @click="pick">
          Open another
        </button>
        <button
          class="rounded border border-slate-300 px-2 py-0.5 dark:border-slate-700"
          @click="reader.close()"
        >
          Close PDF
        </button>
      </div>
      <p v-if="error" class="mb-2 text-sm text-red-600" role="alert">{{ error }}</p>
      <p
        v-if="noTextBanner"
        class="mb-2 rounded bg-amber-100 px-3 py-2 text-sm text-amber-900"
        role="status"
        data-testid="no-text-banner"
      >
        This PDF has no selectable text. Scanned PDFs (OCR) are not supported.
      </p>
      <PdfViewer
        ref="viewer"
        :doc="doc"
        :scale="zoom"
        :reading-session-id="session?.id ?? null"
        @saved="reader.refreshSession()"
      />
    </template>

    <div v-else class="mx-auto max-w-xl pt-10 text-center">
      <h1 class="mb-4 text-2xl font-semibold">Reader</h1>

      <p v-if="status === 'loading'" class="text-slate-600 dark:text-slate-400" role="status">
        Opening {{ fileName }}…
      </p>

      <form
        v-else-if="status === 'password'"
        class="mx-auto max-w-sm text-left"
        data-testid="pdf-password"
        @submit.prevent="submitPassword"
      >
        <p class="mb-2">
          <span class="font-medium">{{ fileName }}</span> is protected with a password.
        </p>
        <input
          v-model="password"
          type="password"
          class="w-full rounded border border-slate-300 px-2 py-1 dark:border-slate-700 dark:bg-slate-900"
          aria-label="PDF password"
          autocomplete="off"
        />
        <p v-if="passwordIncorrect" class="mt-1 text-sm text-red-600" role="alert">
          Wrong password. Try again.
        </p>
        <div class="mt-2 flex gap-2">
          <button
            type="submit"
            class="rounded bg-slate-800 px-3 py-1 text-white dark:bg-slate-200 dark:text-slate-900"
          >
            Open
          </button>
          <button
            type="button"
            class="rounded border border-slate-300 px-3 py-1 dark:border-slate-700"
            @click="reader.close()"
          >
            Cancel
          </button>
        </div>
        <p class="mt-2 text-xs text-slate-500">The password is used only in this browser tab.</p>
      </form>

      <template v-else>
        <p v-if="status === 'invalid'" class="mb-4 text-red-600" role="alert" data-testid="pdf-invalid">
          Can't open this file. It is not a valid PDF or it is damaged.
        </p>
        <p v-else-if="session" class="mb-4" data-testid="pdf-reopen">
          Reopen <span class="font-medium">{{ session.fileName }}</span> to continue reading.
          <button class="ml-2 text-sm underline" @click="reader.close()">Close PDF</button>
        </p>
        <div
          class="rounded-lg border-2 border-dashed p-10"
          :class="
            dragging
              ? 'border-slate-600 bg-slate-100 dark:bg-slate-800'
              : 'border-slate-300 dark:border-slate-700'
          "
          data-testid="pdf-drop-zone"
        >
          <p class="mb-3 text-slate-600 dark:text-slate-400">Drop a PDF here or</p>
          <button
            class="rounded bg-slate-800 px-4 py-2 text-white dark:bg-slate-200 dark:text-slate-900"
            @click="pick"
          >
            Open PDF
          </button>
          <p class="mt-3 text-xs text-slate-500">The file stays on your computer.</p>
        </div>
      </template>
    </div>
  </section>
</template>
