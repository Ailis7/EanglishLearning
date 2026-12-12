<script setup lang="ts">
import type { AddWordResponse, LookupMatch, LookupResponse, WordDetail } from '@el/contracts'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ApiRequestError, useApi } from '~/composables/useApi'
import type { Capture } from '~/utils/reader/capture'
import StatusChip from '../vocabulary/StatusChip.vue'

/**
 * Translation popup (UI_SPEC §2): compact by default (one line per part of speech), expanded on demand
 * (senses, examples, part-of-speech checkboxes). "+ Add" saves the chosen headword with the occurrence.
 */
const props = defineProps<{ capture: Capture; readingSessionId: number | null }>()
const emit = defineEmits<{ close: []; saved: [result: AddWordResponse] }>()
const api = useApi()

const root = ref<HTMLElement | null>(null)
const result = ref<LookupResponse | null>(null)
const loading = ref(false)
const lookupError = ref('')
const headword = ref<string | null>(null)
const posSelected = ref<string[]>([])
const expanded = ref(false)
const own = ref('')
const saving = ref(false)
const saved = ref<AddWordResponse | null>(null)
const saveError = ref('')
const latencyMs = ref<number | null>(null)
const flip = ref(false)
let seq = 0

const MAX_LINES = 3
const MAX_PER_LINE = 3

const match = computed<LookupMatch | null>(
  () => result.value?.matches.find((m) => m.headword === headword.value) ?? null,
)
const posLines = computed(() => {
  const lines = new Map<string, string[]>()
  for (const e of match.value?.entries ?? []) {
    const list = lines.get(e.pos) ?? []
    for (const s of e.senses) for (const t of s.translations) if (!list.includes(t.text)) list.push(t.text)
    lines.set(e.pos, list)
  }
  return [...lines].map(([pos, list]) => ({ pos, preview: list.slice(0, MAX_PER_LINE), total: list.length }))
})
const ipa = computed(() => match.value?.entries.find((e) => e.ipa.length > 0)?.ipa[0] ?? null)
/** "(from "considered")" when the chosen headword is not the selected form itself. */
const fromForm = computed(() =>
  match.value && match.value.matchType !== 'exact' ? props.capture.selectedText : null,
)
const hasTranslations = computed(() => posLines.value.some((l) => l.total > 0))
const userWord = computed(() => result.value?.userWord ?? null)
const notFound = computed(() => result.value !== null && result.value.matches.length === 0)
const needsOwn = computed(
  () =>
    props.capture.precheck === 'not_english' ||
    notFound.value ||
    (match.value !== null && !hasTranslations.value),
)
const canAdd = computed(
  () =>
    !saving.value &&
    saved.value === null &&
    props.readingSessionId !== null &&
    (props.capture.precheck === 'ok' || props.capture.precheck === 'not_english') &&
    !loading.value &&
    (match.value !== null ||
      notFound.value ||
      props.capture.precheck === 'not_english' ||
      lookupError.value !== ''),
)
const suspended = computed(() => (saved.value?.word ?? userWord.value)?.lifecycle === 'suspended')

const precheckMessage = computed(
  () =>
    ({
      ok: '',
      empty: 'Nothing to look up',
      not_english: 'Not an English word',
      too_long: 'Selection too long (at most 8 words or 80 characters)',
    })[props.capture.precheck],
)

async function lookUp() {
  const c = props.capture
  const mySeq = ++seq
  result.value = null
  saved.value = null
  saveError.value = ''
  lookupError.value = ''
  expanded.value = false
  own.value = ''
  latencyMs.value = null
  if (c.precheck !== 'ok') return // BR-DICT-02: no server call
  loading.value = true
  const params = new URLSearchParams({ q: c.selectedText })
  if (c.context?.sentenceStart) params.set('sentenceStart', 'true')
  try {
    const res = await api.get<LookupResponse>(`/api/dictionary/lookup?${params}`)
    if (mySeq !== seq) return
    result.value = res
    // BR-VOC-03: the lemma by default, else the first match.
    const first = res.matches.find((m) => m.matchType === 'lemma') ?? res.matches[0] ?? null
    choose(first?.headword ?? null)
  } catch (e) {
    if (mySeq !== seq) return
    lookupError.value =
      e instanceof ApiRequestError && e.problem.code === 'DICTIONARY_NOT_IMPORTED'
        ? 'The dictionary is not imported yet.'
        : e instanceof Error
          ? e.message
          : 'Lookup failed'
  } finally {
    if (mySeq === seq) loading.value = false
  }
  await nextTick()
  if (mySeq === seq) latencyMs.value = Math.round(performance.now() - c.startedAt)
  place()
}

function choose(h: string | null) {
  headword.value = h
  const m = result.value?.matches.find((x) => x.headword === h)
  posSelected.value = [...new Set(m?.entries.map((e) => e.pos) ?? [])]
}

async function add() {
  if (!canAdd.value || props.readingSessionId === null) return
  const c = props.capture
  const mySeq = seq
  saving.value = true
  saveError.value = ''
  const allPos = posLines.value.map((l) => l.pos)
  const ownText = own.value.trim()
  try {
    const res = await api.post<AddWordResponse>('/api/words', {
      text: match.value?.headword ?? c.selectedText,
      dictionarySelection: match.value
        ? {
            headword: match.value.headword,
            ...(posSelected.value.length < allPos.length ? { pos: posSelected.value } : {}),
          }
        : null,
      ...(ownText ? { translations: [{ text: ownText }] } : {}),
      ...(c.context
        ? {
            occurrence: {
              readingSessionId: props.readingSessionId,
              pageNumber: c.pageNumber,
              selectedText: c.selectedText,
              contextSentence: c.context.sentence,
              selectionStart: c.context.selectionStart,
              selectionEnd: c.context.selectionEnd,
            },
          }
        : {}),
    })
    // The word is saved either way; the result is shown only if the popup still shows this selection.
    emit('saved', res)
    if (mySeq === seq) saved.value = res
  } catch (e) {
    if (mySeq === seq) saveError.value = e instanceof ApiRequestError ? e.message : 'Saving failed'
  } finally {
    saving.value = false
  }
}

async function reactivate() {
  const id = (saved.value?.word ?? userWord.value)?.id
  if (id === undefined) return
  try {
    const word = await api.patch<WordDetail>(`/api/words/${id}`, { lifecycle: 'active' })
    if (saved.value) saved.value = { ...saved.value, word }
    if (result.value?.userWord) result.value.userWord.lifecycle = word.lifecycle
  } catch (e) {
    saveError.value = e instanceof ApiRequestError ? e.message : 'Re-activation failed'
  }
}

function play() {
  const text = match.value?.headword ?? props.capture.selectedText
  if (typeof speechSynthesis === 'undefined' || text === '') return
  speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.lang = 'en-US'
  speechSynthesis.speak(u)
}

const savedMessage = computed(() => {
  const s = saved.value
  if (!s) return ''
  if (s.created) return 'Added ✓'
  return s.occurrenceAdded
    ? 'Already in vocabulary — occurrence saved'
    : 'Already in vocabulary — this spot was saved before'
})

/** Opens below the selection, or above it when there is no room below. */
function place() {
  const el = root.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  flip.value = rect.bottom > window.innerHeight - 8 && rect.top - rect.height > 80
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    emit('close')
    return
  }
  const target = e.target as HTMLElement | null
  if (e.ctrlKey || e.metaKey || e.altKey || target?.closest('input, textarea, select')) return
  const key = e.key.toLowerCase()
  if (key === 'a') void add()
  else if (key === 'e') expanded.value = !expanded.value
  else if (key === 'p') play()
  else return
  e.preventDefault()
}

function onPointerDown(e: PointerEvent) {
  if (root.value && !root.value.contains(e.target as Node)) emit('close')
}

watch(() => props.capture, lookUp)
watch(expanded, () => nextTick(place))
onMounted(() => {
  void lookUp()
  window.addEventListener('keydown', onKey)
  document.addEventListener('pointerdown', onPointerDown, true)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  document.removeEventListener('pointerdown', onPointerDown, true)
})
</script>

<template>
  <div
    ref="root"
    class="absolute z-20 w-[420px] max-w-[90vw] overflow-y-auto rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-900 shadow-xl dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
    :class="expanded ? 'max-h-[60vh]' : ''"
    :style="{
      top: `${capture.top}px`,
      left: `${capture.left}px`,
      transform: flip ? 'translateY(calc(-100% - 2.5rem))' : '',
    }"
    role="dialog"
    aria-label="Translation"
    data-testid="translation-popup"
    :data-latency-ms="latencyMs ?? undefined"
  >
    <p v-if="precheckMessage" class="text-slate-600 dark:text-slate-400" data-testid="popup-precheck">
      {{ precheckMessage }}
    </p>
    <p v-else-if="loading" class="text-slate-500">Looking up “{{ capture.selectedText }}”…</p>
    <p v-else-if="lookupError" class="text-amber-700 dark:text-amber-400">{{ lookupError }}</p>

    <template v-if="result && !loading">
      <template v-if="match">
        <!-- Headword switch: the lemma or the form's own entry (BR-VOC-03). -->
        <div
          v-if="result.matches.length > 1"
          class="mb-1 flex flex-wrap gap-1"
          role="radiogroup"
          aria-label="Headword"
        >
          <button
            v-for="m in result.matches"
            :key="m.headword"
            role="radio"
            :aria-checked="headword === m.headword"
            class="rounded-full border px-2 py-0.5 text-xs"
            :class="
              headword === m.headword
                ? 'border-slate-800 bg-slate-800 text-white dark:border-slate-200 dark:bg-slate-200 dark:text-slate-900'
                : 'border-slate-300 dark:border-slate-600'
            "
            @click="choose(m.headword)"
          >
            {{ m.headword }} ({{ [...new Set(m.entries.map((e) => e.pos))].join(', ') }})
          </button>
        </div>
        <div class="flex items-baseline gap-2">
          <span class="text-base font-semibold" data-testid="popup-headword">{{ headword }}</span>
          <span v-if="ipa" class="text-slate-500">{{ ipa }}</span>
          <button
            class="text-slate-500 hover:text-slate-900 dark:hover:text-white"
            aria-label="Play pronunciation (P)"
            @click="play"
          >
            🔊
          </button>
        </div>
        <p v-if="fromForm" class="text-xs text-slate-500">(from “{{ fromForm }}”)</p>

        <ul v-if="!expanded" class="mt-1 space-y-0.5" data-testid="popup-lines">
          <li v-for="l in posLines.slice(0, MAX_LINES)" :key="l.pos">
            <span class="mr-1 text-slate-500 italic">{{ l.pos }}</span>
            <template v-if="l.total">
              <span v-text="l.preview.join(', ')" />
              <span
                v-if="l.total > l.preview.length"
                class="text-slate-500"
                v-text="` +${l.total - l.preview.length}`"
              />
            </template>
            <span v-else class="text-slate-400">no Russian translation</span>
          </li>
        </ul>

        <div v-else class="mt-2 space-y-3" data-testid="popup-expanded">
          <section v-for="(e, j) in match.entries" :key="j">
            <label class="flex items-center gap-2 font-medium">
              <input
                v-model="posSelected"
                type="checkbox"
                :value="e.pos"
                :aria-label="`Save ${e.pos} translations`"
              />
              <span class="italic">{{ e.pos }}</span>
              <span v-if="e.ipa.length" class="font-normal text-slate-500">{{ e.ipa[0] }}</span>
            </label>
            <ol class="mt-1 ml-6 list-decimal space-y-1">
              <li v-for="(s, k) in e.senses" :key="k">
                <span v-if="s.translations.length" class="mr-1 font-medium">
                  {{ s.translations.map((t) => t.text).join(', ') }}
                </span>
                <span class="text-slate-600 dark:text-slate-400">{{
                  s.gloss ?? `(${s.hint ?? 'translation'})`
                }}</span>
                <span v-if="s.tags.length" class="text-xs text-slate-500"> [{{ s.tags.join(', ') }}]</span>
                <ul v-if="s.examples.length" class="ml-3 text-xs text-slate-500">
                  <li v-for="(x, n) in s.examples.slice(0, 2)" :key="n">“{{ x.text }}”</li>
                </ul>
              </li>
            </ol>
          </section>
        </div>
      </template>

      <template v-else>
        <p class="font-semibold">{{ capture.selectedText }}</p>
        <p class="text-slate-600 dark:text-slate-400">Not in dictionary.</p>
        <p v-if="result.suggestions.length" class="mt-1">
          Did you mean:
          <span
            v-for="s in result.suggestions"
            :key="s.headword"
            class="mr-2 text-slate-600 dark:text-slate-300"
            v-text="s.headword"
          />
        </p>
        <p v-if="userWord && userWord.translations.length" class="mt-1">
          {{ userWord.translations.join(', ') }}
        </p>
      </template>
    </template>

    <template v-if="capture.precheck === 'ok' || capture.precheck === 'not_english'">
      <label v-if="needsOwn" class="mt-2 block">
        <span class="text-slate-600 dark:text-slate-400">{{
          notFound || capture.precheck === 'not_english' ? 'Save with my own translation' : 'Your translation'
        }}</span>
        <input
          v-model="own"
          class="mt-1 w-full rounded border border-slate-300 px-2 py-1 dark:border-slate-700 dark:bg-slate-950"
          aria-label="Your translation"
          maxlength="120"
          @keydown.enter.prevent="add"
        />
      </label>

      <p v-if="userWord && !saved" class="mt-2 flex items-center gap-2" data-testid="popup-in-vocabulary">
        <StatusChip :lifecycle="userWord.lifecycle" :learning="userWord.learning" />
        In vocabulary as
        <NuxtLink :to="`/vocabulary/${userWord.id}`" class="underline">{{ userWord.text }}</NuxtLink>
      </p>

      <div class="mt-2 flex items-center gap-2">
        <button
          class="rounded bg-slate-800 px-3 py-1 text-white disabled:opacity-50 dark:bg-slate-200 dark:text-slate-900"
          :disabled="!canAdd || saved !== null"
          data-testid="popup-add"
          title="Add (A)"
          @click="add"
        >
          + Add
        </button>
        <button
          v-if="match"
          class="rounded border border-slate-300 px-3 py-1 dark:border-slate-600"
          :aria-expanded="expanded"
          title="More (E)"
          @click="expanded = !expanded"
        >
          {{ expanded ? 'Less ▴' : 'More ▾' }}
        </button>
        <button class="ml-auto text-slate-500" aria-label="Close (Esc)" @click="emit('close')">✕</button>
      </div>
      <p v-if="readingSessionId === null" class="mt-1 text-xs text-amber-700">
        Words can't be saved: the server did not register this PDF.
      </p>
      <p v-if="saved" class="mt-2 flex items-center gap-2" role="status" data-testid="popup-saved">
        <StatusChip :lifecycle="saved.word.lifecycle" :learning="saved.word.learning" />
        {{ savedMessage }}
        <NuxtLink :to="`/vocabulary/${saved.word.id}`" class="underline">Open</NuxtLink>
      </p>
      <p v-if="suspended" class="mt-1 text-xs" data-testid="popup-suspended">
        Suspended (not practised). <button class="underline" @click="reactivate">Re-activate</button>
      </p>
      <p v-if="saveError" class="mt-1 text-red-600" role="alert">{{ saveError }}</p>
    </template>
  </div>
</template>
