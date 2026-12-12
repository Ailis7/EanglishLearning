<script setup lang="ts">
import type { LookupResponse } from '@el/contracts'
import { ApiRequestError } from '~/composables/useApi'

/*
 * Phase 2a developer page: tries the local dictionary lookup API. The real popup arrives with the PDF reader
 * (Phase 4); this page can then be removed.
 */
const api = useApi()
const q = ref('considered')
const sentenceStart = ref(false)
const result = ref<LookupResponse | null>(null)
const error = ref('')
const ms = ref(0)

function pick(headword: string) {
  q.value = headword
  run()
}

async function run() {
  error.value = ''
  const t = performance.now()
  try {
    const params = new URLSearchParams({ q: q.value, sentenceStart: String(sentenceStart.value) })
    result.value = await api.get<LookupResponse>(`/api/dictionary/lookup?${params}`)
  } catch (e) {
    result.value = null
    error.value = e instanceof ApiRequestError ? `${e.problem.code}: ${e.message}` : String(e)
  } finally {
    ms.value = Math.round(performance.now() - t)
  }
}
</script>

<template>
  <section class="max-w-4xl">
    <h1 class="mb-2 text-2xl font-semibold">Dictionary lookup (dev)</h1>
    <form class="mb-4 flex flex-wrap items-center gap-3" @submit.prevent="run">
      <input
        v-model="q"
        data-testid="lookup-input"
        class="w-80 rounded border border-slate-300 px-2 py-1 dark:border-slate-700 dark:bg-slate-900"
        aria-label="Word or expression"
      />
      <label class="text-sm"><input v-model="sentenceStart" type="checkbox" /> starts a sentence</label>
      <button class="rounded bg-slate-800 px-3 py-1 text-white dark:bg-slate-200 dark:text-slate-900">
        Look up
      </button>
      <span v-if="result || error" class="text-sm text-slate-500">{{ ms }} ms</span>
    </form>
    <p v-if="error" class="text-red-600">{{ error }}</p>
    <div v-if="result" data-testid="lookup-result">
      <p v-if="result.matches.length === 0">
        Not found.
        <span v-if="result.suggestions.length">
          Did you mean:
          <button
            v-for="s in result.suggestions"
            :key="s.headword"
            class="mr-2 underline"
            @click="pick(s.headword)"
          >
            {{ s.headword }}
          </button>
        </span>
      </p>
      <article v-for="(m, i) in result.matches" :key="i" class="mb-6">
        <h2 class="text-xl font-semibold">
          {{ m.headword }}
          <span class="ml-2 text-sm font-normal text-slate-500">
            {{ m.matchType }}<template v-if="m.formTags?.length"> · {{ m.formTags.join(', ') }}</template>
          </span>
        </h2>
        <div v-for="(e, j) in m.entries" :key="j" class="mt-2">
          <div class="text-sm italic text-slate-600 dark:text-slate-400">
            {{ e.pos }} <span v-if="e.ipa.length">{{ e.ipa.join(' ') }}</span>
          </div>
          <ol class="ml-6 list-decimal">
            <li v-for="(s, k) in e.senses" :key="k" class="mt-1">
              <span v-if="s.translations.length" class="mr-2 font-medium">
                {{ s.translations.map((t) => t.text).join(', ') }}
              </span>
              <span class="text-slate-600 dark:text-slate-400">
                {{ s.gloss ?? `(${s.hint ?? 'translation'})` }}
              </span>
              <span v-if="s.tags.length" class="text-xs text-slate-500"> [{{ s.tags.join(', ') }}]</span>
              <ul v-if="s.examples.length" class="ml-4 text-sm text-slate-500">
                <li v-for="(x, n) in s.examples" :key="n">“{{ x.text }}”</li>
              </ul>
            </li>
          </ol>
        </div>
      </article>
    </div>
  </section>
</template>
