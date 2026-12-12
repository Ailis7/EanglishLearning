<script setup lang="ts">
import type { AddWordResponse, LookupMatch, LookupResponse, SuggestResponse, WordDetail } from '@el/contracts'
import { computed, nextTick, ref, watch } from 'vue'
import { ApiRequestError, useApi } from '~/composables/useApi'
import StatusChip from './StatusChip.vue'

/**
 * Manual add (UI_SPEC §3, BR-VOC-10): autocomplete from the dictionary, popup-like preview, optional own translation.
 * Uses the same lookup and add rules as the PDF popup, without an occurrence.
 */
const emit = defineEmits<{ saved: [result: AddWordResponse] }>()
const api = useApi()

const dialog = ref<HTMLDialogElement | null>(null)
const input = ref<HTMLInputElement | null>(null)
const query = ref('')
const suggestions = ref<SuggestResponse>([])
const result = ref<LookupResponse | null>(null)
const lookupError = ref('')
const headword = ref<string | null>(null)
const posSelected = ref<string[]>([])
const own = ref('')
const saving = ref(false)
const saved = ref<AddWordResponse | null>(null)
const saveError = ref('')
let suggestTimer: ReturnType<typeof setTimeout> | undefined
let suggestSeq = 0
let lookupSeq = 0

const match = computed<LookupMatch | null>(
  () => result.value?.matches.find((m) => m.headword === headword.value) ?? null,
)
/** Compact preview: one line per part of speech, up to 3 translations (UI_SPEC §2 compact popup). */
const posLines = computed(() => {
  const lines = new Map<string, string[]>()
  for (const e of match.value?.entries ?? []) {
    const list = lines.get(e.pos) ?? []
    for (const s of e.senses) for (const t of s.translations) if (!list.includes(t.text)) list.push(t.text)
    lines.set(e.pos, list)
  }
  return [...lines].map(([pos, list]) => ({
    pos,
    preview: list.slice(0, 3),
    more: Math.max(0, list.length - 3),
  }))
})
const ipa = computed(() => match.value?.entries.find((e) => e.ipa.length > 0)?.ipa[0] ?? null)
const fromForm = computed(() =>
  match.value && match.value.matchType !== 'exact' && result.value ? result.value.query : null,
)
const hasDictionaryTranslations = computed(() => posLines.value.some((l) => l.preview.length > 0))
const canSave = computed(
  () =>
    !saving.value &&
    (match.value !== null ||
      (result.value !== null && result.value.matches.length === 0) ||
      lookupError.value !== '') &&
    query.value.trim() !== '',
)

function open() {
  reset()
  dialog.value?.showModal()
  nextTick(() => input.value?.focus())
}

function close() {
  dialog.value?.close()
}

function reset() {
  query.value = ''
  suggestions.value = []
  result.value = null
  lookupError.value = ''
  headword.value = null
  posSelected.value = []
  own.value = ''
  saved.value = null
  saveError.value = ''
  reactivated.value = false
}

defineExpose({ open })

watch(query, (q) => {
  clearTimeout(suggestTimer)
  if (result.value && q !== result.value.query) {
    result.value = null
    lookupError.value = ''
    saved.value = null
  }
  const trimmed = q.trim()
  if (trimmed.length < 2 || result.value) {
    suggestions.value = []
    return
  }
  const seq = ++suggestSeq
  suggestTimer = setTimeout(async () => {
    try {
      const list = await api.get<SuggestResponse>(
        `/api/dictionary/suggest?${new URLSearchParams({ q: trimmed, limit: '8' })}`,
      )
      if (seq === suggestSeq && !result.value) suggestions.value = list
    } catch {
      suggestions.value = []
    }
  }, 150)
})

async function lookUp(text = query.value) {
  clearTimeout(suggestTimer)
  suggestSeq++
  suggestions.value = []
  saved.value = null
  saveError.value = ''
  query.value = text
  const q = text.trim()
  if (q === '') return
  const seq = ++lookupSeq
  // A response for text the user has since changed is dropped, so Save never sends a stale headword.
  const stale = () => seq !== lookupSeq || query.value !== text
  try {
    const res = await api.get<LookupResponse>(`/api/dictionary/lookup?${new URLSearchParams({ q })}`)
    if (stale()) return
    lookupError.value = ''
    result.value = res
    // BR-VOC-03: default to the lemma when the query is an inflected form, else the first match.
    const first = res.matches.find((m) => m.matchType === 'lemma') ?? res.matches[0] ?? null
    choose(first?.headword ?? null)
  } catch (e) {
    if (stale()) return
    result.value = { query: q, matches: [], suggestions: [], userWord: null }
    choose(null)
    lookupError.value =
      e instanceof ApiRequestError
        ? e.problem.code === 'VALIDATION_ERROR'
          ? 'Not an English word. You can still save it with your own translation.'
          : e.problem.code === 'DICTIONARY_NOT_IMPORTED'
            ? 'The dictionary is not imported yet. You can still save the word with your own translation.'
            : e.message
        : 'Lookup failed'
  }
}

function choose(h: string | null) {
  headword.value = h
  const m = result.value?.matches.find((x) => x.headword === h)
  posSelected.value = [...new Set(m?.entries.map((e) => e.pos) ?? [])]
}

/** BR-VOC-02: a re-added suspended word stays suspended; the dialog offers to re-activate it. */
const suspendedId = computed(() => {
  if (saved.value) return saved.value.word.lifecycle === 'suspended' ? saved.value.word.id : null
  return result.value?.userWord?.lifecycle === 'suspended' ? result.value.userWord.id : null
})
const reactivated = ref(false)

async function reactivate() {
  const id = suspendedId.value
  if (id === null) return
  try {
    const word = await api.patch<WordDetail>(`/api/words/${id}`, { lifecycle: 'active' })
    if (saved.value) saved.value = { ...saved.value, word }
    if (result.value?.userWord) result.value.userWord.lifecycle = word.lifecycle
    reactivated.value = true
    emit('saved', { word, created: false })
  } catch (e) {
    saveError.value = e instanceof ApiRequestError ? e.message : 'Re-activation failed'
  }
}

async function save() {
  if (!canSave.value) return
  saving.value = true
  saveError.value = ''
  const ownText = own.value.trim()
  const allPos = posLines.value.map((l) => l.pos)
  try {
    saved.value = await api.post<AddWordResponse>('/api/words', {
      text: match.value?.headword ?? query.value.trim(),
      dictionarySelection: match.value
        ? {
            headword: match.value.headword,
            // All parts of speech is the default; send the subset only when the user narrowed it.
            ...(posSelected.value.length < allPos.length ? { pos: posSelected.value } : {}),
          }
        : null,
      ...(ownText ? { translations: [{ text: ownText }] } : {}),
    })
    emit('saved', saved.value)
  } catch (e) {
    saveError.value = e instanceof ApiRequestError ? e.message : 'Saving failed'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <dialog
    ref="dialog"
    class="m-auto w-[30rem] max-w-full rounded-lg border border-slate-200 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-900/40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
    aria-labelledby="add-word-title"
    data-testid="add-word-dialog"
  >
    <div class="p-5">
      <div class="mb-3 flex items-center">
        <h2 id="add-word-title" class="text-lg font-semibold">Add word</h2>
        <button class="ml-auto text-slate-500" aria-label="Close" @click="close">✕</button>
      </div>

      <form class="relative" @submit.prevent="lookUp()">
        <div class="flex gap-2">
          <input
            ref="input"
            v-model="query"
            class="flex-1 rounded border border-slate-300 px-2 py-1 dark:border-slate-700 dark:bg-slate-950"
            placeholder="English word or expression"
            aria-label="Word or expression"
            maxlength="80"
            autocomplete="off"
            role="combobox"
            :aria-expanded="suggestions.length > 0"
            aria-controls="add-word-suggestions"
          />
          <button
            type="submit"
            class="rounded border border-slate-300 px-3 py-1 text-sm dark:border-slate-700"
          >
            Look up
          </button>
        </div>
        <ul
          v-if="suggestions.length"
          id="add-word-suggestions"
          role="listbox"
          class="absolute z-10 mt-1 w-full rounded border border-slate-200 bg-white shadow dark:border-slate-700 dark:bg-slate-900"
        >
          <li v-for="s in suggestions" :key="s.headword" role="option" :aria-selected="false">
            <button
              type="button"
              class="w-full px-2 py-1 text-left hover:bg-slate-100 dark:hover:bg-slate-800"
              @click="lookUp(s.headword)"
            >
              {{ s.headword }} <span class="text-xs text-slate-500">{{ s.pos.join(', ') }}</span>
            </button>
          </li>
        </ul>
      </form>

      <div v-if="result" class="mt-4" data-testid="add-word-preview">
        <p v-if="lookupError" class="mb-2 text-sm text-amber-700 dark:text-amber-400">{{ lookupError }}</p>
        <template v-else-if="result.matches.length === 0">
          <p class="text-sm">Not in dictionary.</p>
          <p v-if="result.suggestions.length" class="mt-1 text-sm">
            Did you mean:
            <button
              v-for="s in result.suggestions"
              :key="s.headword"
              class="mr-2 underline"
              @click="lookUp(s.headword)"
            >
              {{ s.headword }}
            </button>
          </p>
        </template>
        <template v-else>
          <!-- Headword switch: the lemma or the form's own entry (BR-VOC-03). -->
          <div v-if="result.matches.length > 1" class="mb-2 flex flex-wrap gap-3 text-sm">
            <label v-for="m in result.matches" :key="m.headword">
              <input
                type="radio"
                name="headword"
                :checked="headword === m.headword"
                @change="choose(m.headword)"
              />
              {{ m.headword }}
              <span class="text-slate-500">({{ [...new Set(m.entries.map((e) => e.pos))].join(', ') }})</span>
            </label>
          </div>
          <div class="flex items-baseline gap-2">
            <span class="text-lg font-semibold">{{ headword }}</span>
            <span v-if="ipa" class="text-sm text-slate-500">{{ ipa }}</span>
            <span v-if="fromForm" class="text-sm text-slate-500">(from “{{ fromForm }}”)</span>
          </div>
          <ul class="mt-1 space-y-0.5 text-sm">
            <li v-for="l in posLines" :key="l.pos">
              <label class="flex gap-2">
                <input
                  v-model="posSelected"
                  type="checkbox"
                  :value="l.pos"
                  :aria-label="`Save ${l.pos} translations`"
                />
                <span class="text-slate-500 italic">{{ l.pos }}</span>
                <template v-if="l.preview.length">
                  <span v-text="l.preview.join(', ')" />
                  <span v-if="l.more" class="text-slate-500" v-text="`+${l.more}`" />
                </template>
                <span v-else class="text-slate-400">no Russian translation</span>
              </label>
            </li>
          </ul>
        </template>

        <p
          v-if="result.userWord"
          class="mt-3 flex items-center gap-2 text-sm"
          data-testid="already-in-vocabulary"
        >
          <StatusChip :lifecycle="result.userWord.lifecycle" :learning="result.userWord.learning" />
          Already in your vocabulary as
          <NuxtLink :to="`/vocabulary/${result.userWord.id}`" class="underline" @click="close">
            {{ result.userWord.text }}
          </NuxtLink>
        </p>

        <label class="mt-3 block text-sm">
          Your translation
          <span class="text-slate-500">{{ hasDictionaryTranslations ? '(optional)' : '(recommended)' }}</span>
          <input
            v-model="own"
            class="mt-1 w-full rounded border border-slate-300 px-2 py-1 dark:border-slate-700 dark:bg-slate-950"
            aria-label="Your translation"
            maxlength="120"
            @keydown.enter.prevent="save"
          />
        </label>

        <div class="mt-4 flex items-center gap-3">
          <button
            class="rounded bg-slate-800 px-4 py-1.5 text-white disabled:opacity-50 dark:bg-slate-200 dark:text-slate-900"
            :disabled="!canSave"
            data-testid="add-word-save"
            @click="save"
          >
            + Add
          </button>
          <p v-if="saved" class="text-sm" role="status" data-testid="add-word-result">
            {{ saved.created ? 'Added ✓' : 'Already in your vocabulary' }}
            <NuxtLink :to="`/vocabulary/${saved.word.id}`" class="ml-1 underline" @click="close">
              Open
            </NuxtLink>
          </p>
          <p v-if="saveError" class="text-sm text-red-600" role="alert">{{ saveError }}</p>
        </div>
        <p v-if="suspendedId !== null" class="mt-3 text-sm" data-testid="suspended-note">
          This word is suspended (not practised).
          <button class="underline" @click="reactivate">Re-activate</button>
        </p>
        <p v-else-if="reactivated" class="mt-3 text-sm" role="status">Re-activated ✓</p>
      </div>
    </div>
  </dialog>
</template>
