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
