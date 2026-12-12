<script setup lang="ts">
import type { LearningState, Lifecycle } from '@el/contracts'
import { computed } from 'vue'
import { LEARNING_LABELS, LIFECYCLE_LABELS } from '~/utils/format'

/** Word status chip: the learning state, or the lifecycle when the word is not practised (UI_SPEC §2–3). */
const props = defineProps<{ lifecycle: Lifecycle; learning: LearningState }>()

const chip = computed(() => {
  if (props.lifecycle !== 'active')
    return {
      label: LIFECYCLE_LABELS[props.lifecycle],
      icon: props.lifecycle === 'suspended' ? '⏸' : '✎',
      cls: 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200',
    }
  const cls = {
    new: 'bg-sky-100 text-sky-900 dark:bg-sky-900/40 dark:text-sky-200',
    learning: 'bg-violet-100 text-violet-900 dark:bg-violet-900/40 dark:text-violet-200',
    well_learned: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-200',
  }[props.learning]
  const icon = { new: '●', learning: '◐', well_learned: '✓' }[props.learning]
  return { label: LEARNING_LABELS[props.learning], icon, cls }
})
</script>

<template>
  <!-- Colour is never the only signal (UI_SPEC §9): icon + text. -->
  <span
    class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap"
    :class="chip.cls"
    data-testid="status-chip"
  >
    <span aria-hidden="true">{{ chip.icon }}</span>{{ chip.label }}
  </span>
</template>
