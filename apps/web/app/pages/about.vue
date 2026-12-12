<script setup lang="ts">
import type { DictionarySource } from '@el/contracts'

// BR-DICT-08: every dictionary source is shown with its version, licence and attribution.
const api = useApi()
const sources = ref<DictionarySource[] | null>(null)
const error = ref('')
onMounted(async () => {
  try {
    sources.value = await api.get<DictionarySource[]>('/api/dictionary/sources')
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
})
const date = (iso: string) => new Date(iso).toLocaleDateString()
</script>

<template>
  <section class="max-w-3xl">
    <h1 class="mb-2 text-2xl font-semibold">About</h1>
    <p class="mb-6 text-slate-600 dark:text-slate-400">
      Personal English vocabulary trainer. All dictionary data is stored locally; lookups never leave this
      computer.
    </p>

    <h2 class="mb-2 text-lg font-semibold">Dictionary sources</h2>
    <p v-if="error" class="text-red-600">Could not load the sources: {{ error }}</p>
    <p v-else-if="sources === null" class="text-slate-500">Loading…</p>
    <p
      v-else-if="sources.length === 0"
      data-testid="no-dictionary"
      class="text-slate-600 dark:text-slate-400"
    >
      No dictionary imported yet. Run <code>pnpm dict:import --kaikki-en default</code> (see README).
    </p>
    <ul v-else class="space-y-4">
      <li
        v-for="s in sources"
        :key="s.code"
        class="rounded border border-slate-200 p-4 dark:border-slate-800"
        data-testid="dictionary-source"
      >
        <div class="font-medium">{{ s.name }}</div>
        <dl class="mt-2 grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1 text-sm">
          <dt class="text-slate-500">Version</dt>
          <dd>{{ s.version }} (imported {{ date(s.importedAt) }})</dd>
          <dt class="text-slate-500">Licence</dt>
          <dd>
            <a :href="s.licenseUrl" class="underline" target="_blank" rel="noopener">{{ s.license }}</a>
          </dd>
          <dt class="text-slate-500">Attribution</dt>
          <dd>{{ s.attribution }}</dd>
          <dt class="text-slate-500">Source</dt>
          <dd>
            <a :href="s.sourceUrl" class="break-all underline" target="_blank" rel="noopener">{{
              s.sourceUrl
            }}</a>
          </dd>
        </dl>
      </li>
    </ul>
    <p class="mt-6 text-sm text-slate-500">
      Dictionary content is licensed under CC BY-SA 4.0. If you share the database or exports, keep this
      attribution and the same licence.
    </p>
  </section>
</template>
