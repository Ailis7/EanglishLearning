<script setup lang="ts">
import type { LookupResponse, OccurrenceList, WordDetail } from '@el/contracts'
import DictionaryEntryView from '~/components/dictionary/DictionaryEntryView.vue'
import StatusChip from '~/components/vocabulary/StatusChip.vue'
import TranslationEditor from '~/components/vocabulary/TranslationEditor.vue'
import { ApiRequestError } from '~/composables/useApi'
import { formatDate, formatPercent } from '~/utils/format'

/** Word detail (UI_SPEC §3, BR-STAT-05). */
const route = useRoute()
const router = useRouter()
const api = useApi()
const id = computed(() => Number(route.params.id))

const word = ref<WordDetail | null>(null)
const notFound = ref(false)
const error = ref('')
const busy = ref(false)
const editing = ref(false)
const editText = ref('')
const dictionary = ref<LookupResponse | null>(null)
const dictionaryNote = ref('')
const deleteDialog = ref<HTMLDialogElement | null>(null)
const resetDialog = ref<HTMLDialogElement | null>(null)

async function load() {
  try {
    word.value = await api.get<WordDetail>(`/api/words/${id.value}`)
    loadDictionary(word.value.text)
  } catch (e) {
    if (e instanceof ApiRequestError && e.problem.status === 404) notFound.value = true
    else error.value = e instanceof Error ? e.message : 'Loading failed'
  }
}

async function loadDictionary(text: string) {
  dictionaryNote.value = ''
  try {
    dictionary.value = await api.get<LookupResponse>(
      `/api/dictionary/lookup?${new URLSearchParams({ q: text })}`,
    )
  } catch (e) {
    dictionary.value = null
    dictionaryNote.value =
      e instanceof ApiRequestError && e.problem.code === 'DICTIONARY_NOT_IMPORTED'
        ? 'The dictionary is not imported.'
        : 'Not in the dictionary.'
  }
}

/** Runs a mutation that returns the fresh WordDetail; errors are shown above the page. */
async function mutate(fn: () => Promise<WordDetail>) {
  busy.value = true
  error.value = ''
  try {
    word.value = await fn()
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Saving failed'
  } finally {
    busy.value = false
  }
}

function startEdit() {
  editText.value = word.value?.text ?? ''
  editing.value = true
}

async function saveText() {
  const text = editText.value.trim()
  if (!word.value || text === '' || text === word.value.text) {
    editing.value = false
    return
  }
  await mutate(() => api.patch<WordDetail>(`/api/words/${id.value}`, { text }))
  if (!error.value) {
    editing.value = false
    loadDictionary(text)
  }
}

const setLifecycle = (lifecycle: 'active' | 'suspended') =>
  mutate(() => api.patch<WordDetail>(`/api/words/${id.value}`, { lifecycle }))

async function confirmReset() {
  resetDialog.value?.close()
  await mutate(() => api.post<WordDetail>(`/api/words/${id.value}/reset`))
}

const deleteError = ref('')

async function confirmDelete() {
  busy.value = true
  deleteError.value = ''
  try {
    await api.del(`/api/words/${id.value}`)
    deleteDialog.value?.close()
    await router.push('/vocabulary')
  } catch (e) {
    deleteError.value = e instanceof Error ? e.message : 'Delete failed'
  } finally {
    busy.value = false
  }
}

const translationsUrl = computed(() => `/api/words/${id.value}/translations`)
const onToggle = (tid: number, isActive: boolean) =>
  mutate(() => api.patch<WordDetail>(`${translationsUrl.value}/${tid}`, { isActive }))
const onAdd = (text: string) => mutate(() => api.post<WordDetail>(translationsUrl.value, { text }))
const onEdit = (tid: number, text: string) =>
  mutate(() => api.patch<WordDetail>(`${translationsUrl.value}/${tid}`, { text }))
const onRemove = (tid: number) => mutate(() => api.del<WordDetail>(`${translationsUrl.value}/${tid}`))
const onReorder = (ids: number[]) =>
  mutate(() => api.put<WordDetail>(`${translationsUrl.value}/order`, { ids }))

async function moreOccurrences() {
  if (!word.value) return
  try {
    const page = await api.get<OccurrenceList>(
      `/api/words/${id.value}/occurrences?limit=20&offset=${word.value.occurrences.items.length}`,
    )
    word.value.occurrences = { total: page.total, items: [...word.value.occurrences.items, ...page.items] }
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Loading failed'
  }
}

function speak() {
  if (!word.value || !('speechSynthesis' in window)) return
  const u = new SpeechSynthesisUtterance(word.value.text)
  u.lang = 'en-US'
  speechSynthesis.cancel()
  speechSynthesis.speak(u)
}

const DIRECTION_LABELS = { ru_en: 'Russian → English', en_ru: 'English → Russian' } as const
const STATE_LABELS = { new: 'New', learning: 'Learning', review: 'Review', relearning: 'Relearning' } as const

onMounted(load)
</script>

<template>
  <section class="max-w-4xl">
    <NuxtLink to="/vocabulary" class="text-sm text-slate-500 hover:underline">← Vocabulary</NuxtLink>
    <p v-if="notFound" class="mt-4">This word does not exist (it may have been deleted).</p>
    <p v-if="error" class="mt-2 text-red-600" role="alert">{{ error }}</p>

    <template v-if="word">
      <header class="mt-2 flex flex-wrap items-center gap-3">
        <form v-if="editing" class="flex gap-2" @submit.prevent="saveText">
          <input
            v-model="editText"
            class="rounded border border-slate-300 px-2 py-1 text-xl dark:border-slate-700 dark:bg-slate-900"
            aria-label="Word text"
            maxlength="80"
          />
          <button class="text-sm underline" type="submit" :disabled="busy">Save</button>
          <button class="text-sm underline" type="button" @click="editing = false">Cancel</button>
        </form>
        <template v-else>
          <h1 class="text-2xl font-semibold" data-testid="word-title">{{ word.text }}</h1>
          <button class="text-xs text-slate-500 underline" aria-label="Edit spelling" @click="startEdit">
            Edit
          </button>
        </template>
        <span v-if="word.ipa" class="text-slate-500">{{ word.ipa }}</span>
        <button class="text-slate-500" aria-label="Play pronunciation" title="Play" @click="speak">🔊</button>
        <StatusChip :lifecycle="word.lifecycle" :learning="word.learning" />
        <div class="ml-auto flex gap-2 text-sm">
          <button
            v-if="word.lifecycle === 'suspended'"
            class="rounded border border-slate-300 px-2 py-1 dark:border-slate-700"
            :disabled="busy"
            @click="setLifecycle('active')"
          >
            Re-activate
          </button>
          <button
            v-else
            class="rounded border border-slate-300 px-2 py-1 dark:border-slate-700"
            :disabled="busy"
            title="Remove from active learning; progress is kept"
            @click="setLifecycle('suspended')"
          >
            Suspend
          </button>
          <button
            class="rounded border border-slate-300 px-2 py-1 dark:border-slate-700"
            :disabled="busy"
            @click="resetDialog?.showModal()"
          >
            Reset progress
          </button>
          <button
            class="rounded border border-red-300 px-2 py-1 text-red-700 dark:border-red-800 dark:text-red-400"
            :disabled="busy"
            @click="deleteDialog?.showModal()"
          >
            Delete
          </button>
        </div>
      </header>
      <p
        v-if="word.lifecycle === 'needs_translation'"
        class="mt-2 text-sm text-amber-700 dark:text-amber-400"
      >
        This word has no active translation, so it is not practised. Add or activate one below.
      </p>

      <h2 class="mt-6 mb-2 text-lg font-semibold">Practice translations</h2>
      <TranslationEditor
        :translations="word.translations"
        :busy="busy"
        @toggle="onToggle"
        @add="onAdd"
        @edit="onEdit"
        @remove="onRemove"
        @reorder="onReorder"
      />

      <h2 class="mt-6 mb-2 text-lg font-semibold">Learning</h2>
      <table class="text-sm" data-testid="learning-table">
        <thead class="text-left text-xs text-slate-500 uppercase">
          <tr>
            <th class="pr-6 font-medium">Direction</th>
            <th class="pr-6 font-medium">State</th>
            <th class="pr-6 font-medium">Next review</th>
            <th class="pr-6 font-medium">Stability</th>
            <th class="pr-6 font-medium">Recall probability</th>
            <th class="pr-6 font-medium">Reviews</th>
            <th class="font-medium">Lapses</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="c in word.cards" :key="c.direction">
            <td class="pr-6">{{ DIRECTION_LABELS[c.direction] }}</td>
            <td class="pr-6">{{ STATE_LABELS[c.state] }}</td>
            <td class="pr-6">{{ c.state === 'new' ? '—' : formatDate(c.dueAt) }}</td>
            <td class="pr-6">{{ c.state === 'new' ? '—' : `${c.stability.toFixed(1)} d` }}</td>
            <td class="pr-6">{{ formatPercent(c.retrievability) }}</td>
            <td class="pr-6 tabular-nums">{{ c.reps }}</td>
            <td class="tabular-nums">{{ c.lapses }}</td>
          </tr>
        </tbody>
      </table>
      <p class="mt-1 text-xs text-slate-500">
        Added {{ formatDate(word.createdAt) }}. Answer history appears after practice.
      </p>

      <h2 class="mt-6 mb-2 text-lg font-semibold">Contexts</h2>
      <p v-if="word.occurrences.total === 0" class="text-sm text-slate-500">Not met in a PDF yet.</p>
      <ul v-else class="space-y-2 text-sm">
        <li v-for="o in word.occurrences.items" :key="o.id">
          <div class="text-xs text-slate-500">{{ o.fileName }}, p. {{ o.pageNumber }}</div>
          <span v-text="o.contextSentence.slice(0, o.selectionStart)" />
          <mark
            class="rounded bg-yellow-200 px-0.5 dark:bg-yellow-700/60"
            v-text="o.contextSentence.slice(o.selectionStart, o.selectionEnd)"
          />
          <span v-text="o.contextSentence.slice(o.selectionEnd)" />
        </li>
      </ul>
      <button
        v-if="word.occurrences.items.length < word.occurrences.total"
        class="mt-2 text-sm underline"
        @click="moreOccurrences"
      >
        More contexts
      </button>

      <h2 class="mt-6 mb-2 text-lg font-semibold">Dictionary</h2>
      <p v-if="dictionaryNote" class="text-sm text-slate-500">{{ dictionaryNote }}</p>
      <p v-else-if="dictionary && dictionary.matches.length === 0" class="text-sm text-slate-500">
        Not in the dictionary.
      </p>
      <DictionaryEntryView v-else-if="dictionary" :matches="dictionary.matches" />

      <dialog
        ref="resetDialog"
        class="m-auto max-w-md rounded-lg p-5 backdrop:bg-slate-900/40 dark:bg-slate-900 dark:text-slate-100"
        aria-labelledby="reset-title"
      >
        <h2 id="reset-title" class="mb-2 font-semibold">Reset progress for “{{ word.text }}”?</h2>
        <p class="mb-4 text-sm">Both directions start again as new cards. Your answer history is kept.</p>
        <div class="flex justify-end gap-2">
          <button class="rounded border px-3 py-1 text-sm" @click="resetDialog?.close()">Cancel</button>
          <button
            class="rounded bg-slate-800 px-3 py-1 text-sm text-white"
            :disabled="busy"
            @click="confirmReset"
          >
            Reset
          </button>
        </div>
      </dialog>
      <dialog
        ref="deleteDialog"
        class="m-auto max-w-md rounded-lg p-5 backdrop:bg-slate-900/40 dark:bg-slate-900 dark:text-slate-100"
        aria-labelledby="delete-title"
      >
        <h2 id="delete-title" class="mb-2 font-semibold">Delete “{{ word.text }}” permanently?</h2>
        <p class="mb-4 text-sm">
          This removes the word, its translations, contexts and all learning history. It cannot be undone.
        </p>
        <p v-if="deleteError" class="mb-3 text-sm text-red-600" role="alert">{{ deleteError }}</p>
        <div class="flex justify-end gap-2">
          <button class="rounded border px-3 py-1 text-sm" @click="deleteDialog?.close()">Cancel</button>
          <button
            class="rounded bg-red-700 px-3 py-1 text-sm text-white"
            :disabled="busy"
            @click="confirmDelete"
          >
            Delete permanently
          </button>
        </div>
      </dialog>
    </template>
  </section>
</template>
