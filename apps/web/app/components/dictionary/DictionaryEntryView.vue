<script setup lang="ts">
import type { LookupMatch } from '@el/contracts'

/** Expanded dictionary view (UI_SPEC §2 "expanded", §3 word detail): parts of speech, senses, translations, examples. */
defineProps<{ matches: LookupMatch[]; maxExamples?: number }>()
</script>

<template>
  <div data-testid="dictionary-view">
    <article v-for="(m, i) in matches" :key="i" class="mb-4">
      <h3 class="font-semibold">
        {{ m.headword }}
        <span v-if="m.matchType !== 'exact'" class="ml-1 text-xs font-normal text-slate-500">
          {{
            m.matchType === 'lemma' ? 'base form' : m.matchType === 'variant' ? 'spelling variant' : 'phrase'
          }}
        </span>
      </h3>
      <div v-for="(e, j) in m.entries" :key="j" class="mt-1">
        <div class="text-sm text-slate-600 italic dark:text-slate-400">
          {{ e.pos }} <span v-if="e.ipa.length" class="not-italic">{{ e.ipa[0] }}</span>
        </div>
        <ol class="ml-6 list-decimal text-sm">
          <li v-for="(s, k) in e.senses" :key="k" class="mt-0.5">
            <span v-if="s.translations.length" class="mr-2 font-medium">
              {{ s.translations.map((t) => t.text).join(', ') }}
            </span>
            <span class="text-slate-600 dark:text-slate-400">{{
              s.gloss ?? `(${s.hint ?? 'translation'})`
            }}</span>
            <span v-if="s.tags.length" class="text-xs text-slate-500"> [{{ s.tags.join(', ') }}]</span>
            <ul v-if="s.examples.length" class="ml-4 text-slate-500">
              <li v-for="(x, n) in s.examples.slice(0, maxExamples ?? 2)" :key="n">“{{ x.text }}”</li>
            </ul>
          </li>
        </ol>
      </div>
    </article>
  </div>
</template>
