<script setup lang="ts">
import {
  LEARNING_STATES,
  LIFECYCLES,
  type LearningState,
  type Lifecycle,
  type WordListResponse,
  type WordListSort,
} from '@el/contracts'
import AddWordDialog from '~/components/vocabulary/AddWordDialog.vue'
import WordList from '~/components/vocabulary/WordList.vue'
import { LEARNING_LABELS, LIFECYCLE_LABELS } from '~/utils/format'

/** Vocabulary list (UI_SPEC §3). */
const api = useApi()
const route = useRoute()
const reader = useReader()
const PAGE = 50

const search = ref('')
const lifecycle = ref<Lifecycle | ''>('')
const learning = ref<LearningState | ''>('')
const sort = ref<WordListSort>('created_desc')
/** BR-OCC-04: words with an occurrence in the current PDF ("From current PDF" toggle). */
const fromPdf = ref(route.query.pdf === 'current')
const currentPdf = computed(() => reader.session.value)
const items = ref<WordListResponse['items']>([])
const total = ref(0)
const loading = ref(false)
const error = ref('')
const addDialog = ref<InstanceType<typeof AddWordDialog> | null>(null)
let seq = 0

const SORTS: { value: WordListSort; label: string }[] = [
  { value: 'created_desc', label: 'Newest first' },
  { value: 'alpha', label: 'A–Z' },
  { value: 'due_asc', label: 'Next review' },
  { value: 'mistakes_desc', label: 'Most mistakes' },
]

async function load(append = false) {
  const mySeq = ++seq
  loading.value = true
  error.value = ''
  const params = new URLSearchParams({
    sort: sort.value,
    limit: String(PAGE),
    offset: String(append ? items.value.length : 0),
  })
  if (search.value.trim()) params.set('search', search.value.trim())
  if (lifecycle.value) params.set('lifecycle', lifecycle.value)
  if (learning.value) params.set('learning', learning.value)
  if (fromPdf.value && currentPdf.value) params.set('pdfFingerprint', currentPdf.value.pdfFingerprint)
  try {
    const res = await api.get<WordListResponse>(`/api/words?${params}`)
    if (mySeq !== seq) return
    items.value = append ? [...items.value, ...res.items] : res.items
    total.value = res.total
  } catch (e) {
    if (mySeq === seq) error.value = e instanceof Error ? e.message : 'Loading failed'
  } finally {
    if (mySeq === seq) loading.value = false
  }
}

let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(search, () => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => load(), 200)
})
watch([lifecycle, learning, sort, fromPdf], () => load())
onMounted(async () => {
  // The current PDF is restored first, so the "From current PDF" filter applies to the first load.
  await reader.restore()
  await load()
})

const filtered = computed(
  () =>
    search.value.trim() !== '' ||
    lifecycle.value !== '' ||
    learning.value !== '' ||
    (fromPdf.value && currentPdf.value !== null),
)
</script>

<template>
  <section>
    <div class="mb-4 flex items-center gap-4">
      <h1 class="text-2xl font-semibold">Vocabulary</h1>
      <span class="text-sm text-slate-500" data-testid="word-total">
        {{ total }} {{ total === 1 ? 'word' : 'words' }}
      </span>
      <button
        class="ml-auto rounded bg-slate-800 px-3 py-1.5 text-sm text-white dark:bg-slate-200 dark:text-slate-900"
        @click="addDialog?.open()"
      >
        + Add word
      </button>
    </div>

    <div class="mb-4 flex flex-wrap items-center gap-3 text-sm">
      <input
        v-model="search"
        type="search"
        class="w-64 rounded border border-slate-300 px-2 py-1 dark:border-slate-700 dark:bg-slate-900"
        placeholder="Search English or Russian"
        maxlength="80"
        aria-label="Search"
      />
      <select
        v-model="lifecycle"
        aria-label="Status"
        class="rounded border border-slate-300 px-2 py-1 dark:border-slate-700 dark:bg-slate-900"
      >
        <option value="">Any status</option>
        <option v-for="l in LIFECYCLES" :key="l" :value="l">{{ LIFECYCLE_LABELS[l] }}</option>
      </select>
      <select
        v-model="learning"
        aria-label="Learning"
        class="rounded border border-slate-300 px-2 py-1 dark:border-slate-700 dark:bg-slate-900"
      >
        <option value="">Any progress</option>
        <option v-for="l in LEARNING_STATES" :key="l" :value="l">{{ LEARNING_LABELS[l] }}</option>
      </select>
      <select
        v-model="sort"
        aria-label="Sort"
        class="rounded border border-slate-300 px-2 py-1 dark:border-slate-700 dark:bg-slate-900"
      >
        <option v-for="s in SORTS" :key="s.value" :value="s.value">{{ s.label }}</option>
      </select>
      <label v-if="currentPdf" class="flex items-center gap-1" :title="currentPdf.fileName">
        <input v-model="fromPdf" type="checkbox" data-testid="from-current-pdf" />
        From current PDF
        <span class="max-w-40 truncate text-slate-500">({{ currentPdf.fileName }})</span>
      </label>
    </div>

    <p v-if="error" class="text-red-600" role="alert">{{ error }}</p>
    <p
      v-else-if="!loading && items.length === 0"
      class="text-slate-600 dark:text-slate-400"
      data-testid="word-list-empty"
    >
      {{ filtered ? 'No words match.' : 'No words yet. Add one here or from the Reader.' }}
    </p>
    <template v-else>
      <WordList :items="items" />
      <button
        v-if="items.length < total"
        class="mt-4 rounded border border-slate-300 px-3 py-1 text-sm dark:border-slate-700"
        :disabled="loading"
        @click="load(true)"
      >
        Load more
      </button>
    </template>

    <AddWordDialog ref="addDialog" @saved="load()" />
  </section>
</template>
