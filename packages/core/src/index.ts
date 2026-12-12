export { clampNow } from './time/clock.js'
export {
  compactKey,
  contractionVariants,
  expandContractions,
  normalizeAnswer,
  normalizeKey,
  numberToWords,
  stripLeadingMarkers,
  type Lang,
} from './normalize/normalize.js'
export { expandParentheses, expandTranslation, splitTopLevel } from './normalize/translations.js'
export {
  MAX_LOOKUP_CHARS,
  MAX_LOOKUP_WORDS,
  MAX_PHRASE_CANDIDATES,
  phraseLemmaCandidates,
  prepareLookup,
  rankExactGroups,
  userWordKeys,
  type HeadwordGroup,
  type LookupPreparation,
  type PreparedLookup,
} from './lookup/lookup.js'
export {
  FSRS_MODEL,
  WELL_LEARNED_MIN_RETRIEVABILITY,
  WELL_LEARNED_STABILITY_DAYS,
  clampToLastReview,
  createScheduler,
  forgetCard,
  learningState,
  newCard,
  retrievability,
  type CardFields,
  type Scheduler,
} from './scheduling/scheduling.js'
export {
  MAX_TRANSLATION_CHARS,
  MAX_WORD_CHARS,
  MAX_WORD_WORDS,
  SNAPSHOT_PER_SENSE,
  deriveLifecycle,
  filterAndSortWords,
  matchesSearch,
  prepareTranslationText,
  prepareWordText,
  snapshotTranslations,
  type ListableWord,
  type PreparedWordText,
  type SnapshotEntry,
  type SnapshotTranslation,
  type WordListQuery,
} from './vocabulary/vocabulary.js'
