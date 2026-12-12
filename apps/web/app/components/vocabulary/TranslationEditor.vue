<script setup lang="ts">
import type { WordTranslation } from '@el/contracts'
import { computed, ref, watch } from 'vue'

/**
 * Practice translations (UI_SPEC §3, BR-VOC-05): activate/deactivate, origin badge, add, edit and delete own ones,
 * reorder. Presentational: the page sends the API calls and passes the fresh list back in.
 */
const props = defineProps<{ translations: WordTranslation[]; busy?: boolean }>()
const emit = defineEmits<{
  toggle: [id: number, isActive: boolean]
  add: [text: string]
  edit: [id: number, text: string]
  remove: [id: number]
  reorder: [ids: number[]]
}>()

const newText = ref('')
const editingId = ref<number | null>(null)
const editText = ref('')
/**
 * BR-PROMPT-01: RU→EN prompts use up to 3 active translations of the part of speech of the first active
 * translation (an own translation without a part of speech counts as its own group).
 */
const promptIds = computed(() => {
  const active = props.translations.filter((t) => t.isActive)
  const pos = active[0]?.pos ?? null
  return new Set(
    active
      .filter((t) => t.pos === pos)
      .slice(0, 3)
      .map((t) => t.id),
  )
})

// The new-translation field is cleared only when the list changes (the add succeeded), so a 409 keeps the text.
const pendingNew = ref<string | null>(null)
watch(
  () => props.translations,
  (list) => {
    if (pendingNew.value !== null && list.some((t) => t.text === pendingNew.value)) newText.value = ''
    pendingNew.value = null
  },
)

/** Controlled checkbox: the DOM is reset at once and follows the prop when the server confirms the change. */
function onToggle(event: Event, t: WordTranslation) {
  const box = event.target as HTMLInputElement
  box.checked = t.isActive
  emit('toggle', t.id, !t.isActive)
}

function submitNew() {
  const text = newText.value.trim()
  if (text === '') return
  pendingNew.value = text
  emit('add', text)
}

function startEdit(t: WordTranslation) {
  editingId.value = t.id
  editText.value = t.text
}

function submitEdit(id: number) {
  const text = editText.value.trim()
  if (text !== '') emit('edit', id, text)
  editingId.value = null
}

function move(index: number, delta: number) {
  const ids = props.translations.map((t) => t.id)
  const target = index + delta
  if (target < 0 || target >= ids.length) return
  ;[ids[index], ids[target]] = [ids[target]!, ids[index]!]
  emit('reorder', ids)
}
</script>

<template>
  <div data-testid="translation-editor">
    <p v-if="translations.length === 0" class="mb-2 text-sm text-slate-500">
      No translations yet. Add your own below.
    </p>
    <ul class="divide-y divide-slate-100 dark:divide-slate-800">
      <li
        v-for="(t, i) in translations"
        :key="t.id"
        class="flex items-center gap-3 py-1.5"
        data-testid="translation-row"
      >
        <input
          type="checkbox"
          :checked="t.isActive"
          :disabled="busy"
          :aria-label="`Use ${t.text} in practice`"
          @change="onToggle($event, t)"
        />
        <template v-if="editingId === t.id">
          <form class="flex flex-1 gap-2" @submit.prevent="submitEdit(t.id)">
            <input
              v-model="editText"
              class="flex-1 rounded border border-slate-300 px-2 py-0.5 dark:border-slate-700 dark:bg-slate-900"
              aria-label="Edit translation"
              maxlength="120"
            />
            <button class="text-sm underline" type="submit">Save</button>
            <button class="text-sm underline" type="button" @click="editingId = null">Cancel</button>
          </form>
        </template>
        <template v-else>
          <span class="flex-1" :class="{ 'text-slate-400 line-through': !t.isActive }">
            {{ t.text }}
            <span v-if="t.pos || t.senseGloss" class="ml-1 text-xs text-slate-500">
              {{ [t.pos, t.senseGloss].filter(Boolean).join(' · ') }}
            </span>
            <span
              v-if="promptIds.has(t.id)"
              class="ml-1 text-xs text-slate-400"
              title="Used in RU→EN prompts"
            >
              prompt
            </span>
          </span>
          <span
            class="rounded px-1.5 text-xs"
            :class="
              t.origin === 'user'
                ? 'bg-indigo-100 text-indigo-900 dark:bg-indigo-900/40 dark:text-indigo-200'
                : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
            "
            v-text="t.origin === 'user' ? 'mine' : 'dictionary'"
          />
          <button
            class="px-1 text-slate-500 disabled:opacity-30"
            :disabled="busy || i === 0"
            :aria-label="`Move ${t.text} up`"
            @click="move(i, -1)"
          >
            ↑
          </button>
          <button
            class="px-1 text-slate-500 disabled:opacity-30"
            :disabled="busy || i === translations.length - 1"
            :aria-label="`Move ${t.text} down`"
            @click="move(i, 1)"
          >
            ↓
          </button>
          <template v-if="t.origin === 'user'">
            <button
              class="text-xs underline"
              :disabled="busy"
              :aria-label="`Edit ${t.text}`"
              @click="startEdit(t)"
            >
              Edit
            </button>
            <button
              class="text-xs text-red-700 underline dark:text-red-400"
              :disabled="busy"
              :aria-label="`Delete ${t.text}`"
              @click="emit('remove', t.id)"
            >
              Delete
            </button>
          </template>
        </template>
      </li>
    </ul>
    <form class="mt-3 flex gap-2" @submit.prevent="submitNew">
      <input
        v-model="newText"
        class="w-72 rounded border border-slate-300 px-2 py-1 dark:border-slate-700 dark:bg-slate-900"
        placeholder="Add your own translation"
        aria-label="New translation"
        maxlength="120"
      />
      <button
        type="submit"
        class="rounded bg-slate-800 px-3 py-1 text-sm text-white disabled:opacity-50 dark:bg-slate-200 dark:text-slate-900"
        :disabled="busy || newText.trim() === ''"
      >
        Add
      </button>
    </form>
  </div>
</template>
