import type { LearningState, Lifecycle } from '@el/contracts'

// Labels and formatting shared by the vocabulary screens (UI_SPEC §3; English labels, D6).

export const LIFECYCLE_LABELS: Record<Lifecycle, string> = {
  active: 'Active',
  needs_translation: 'Needs translation',
  suspended: 'Suspended',
}

export const LEARNING_LABELS: Record<LearningState, string> = {
  new: 'New',
  learning: 'Learning',
  well_learned: 'Well learned',
}

/** Date in the browser's time zone (ARCHITECTURE §9). */
export function formatDate(iso: string | null, withTime = false): string {
  if (iso === null) return '—'
  return new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium',
    ...(withTime ? { timeStyle: 'short' } : {}),
  }).format(new Date(iso))
}

export function formatPercent(value: number | null): string {
  return value === null ? '—' : `${Math.round(value * 100)} %`
}
