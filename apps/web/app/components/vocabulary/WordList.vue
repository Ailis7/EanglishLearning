<script setup lang="ts">
import type { WordListItem } from '@el/contracts'
import { formatDate } from '~/utils/format'
import StatusChip from './StatusChip.vue'

/** Vocabulary rows (UI_SPEC §3): word, translations preview, status, next review, mistakes, added date. */
defineProps<{ items: WordListItem[] }>()
</script>

<template>
  <table class="w-full text-left text-sm" data-testid="word-list">
    <thead class="border-b border-slate-200 text-xs text-slate-500 uppercase dark:border-slate-800">
      <tr>
        <th class="py-2 pr-3 font-medium">Word</th>
        <th class="py-2 pr-3 font-medium">Translations</th>
        <th class="py-2 pr-3 font-medium">Status</th>
        <th class="py-2 pr-3 font-medium">Next review</th>
        <th class="py-2 pr-3 text-right font-medium">Mistakes</th>
        <th class="py-2 font-medium">Added</th>
      </tr>
    </thead>
    <tbody>
      <tr
        v-for="w in items"
        :key="w.id"
        class="border-b border-slate-100 dark:border-slate-800/60"
        data-testid="word-row"
      >
        <td class="py-2 pr-3 font-medium">
          <NuxtLink :to="`/vocabulary/${w.id}`" class="hover:underline">{{ w.text }}</NuxtLink>
        </td>
        <td class="py-2 pr-3 text-slate-700 dark:text-slate-300">
          <span v-if="w.translationsPreview.length">{{ w.translationsPreview.join(', ') }}</span>
          <span v-else class="text-slate-400 italic">no translation</span>
        </td>
        <td class="py-2 pr-3"><StatusChip :lifecycle="w.lifecycle" :learning="w.learning" /></td>
        <td class="py-2 pr-3 text-slate-600 dark:text-slate-400">{{ formatDate(w.nextDueAt) }}</td>
        <td class="py-2 pr-3 text-right tabular-nums">{{ w.mistakes }}</td>
        <td class="py-2 text-slate-600 dark:text-slate-400">{{ formatDate(w.createdAt) }}</td>
      </tr>
    </tbody>
  </table>
</template>
