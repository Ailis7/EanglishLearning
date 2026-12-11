// Shared literal unions used by web, server and core (ARCHITECTURE §4).
export const DIRECTIONS = ['ru_en', 'en_ru'] as const
export type Direction = (typeof DIRECTIONS)[number]

export const SESSION_DIRECTIONS = ['ru_en', 'en_ru', 'mixed'] as const
export type SessionDirection = (typeof SESSION_DIRECTIONS)[number]

export const SESSION_SIZES = [10, 20, 30, 50] as const
export type SessionSize = (typeof SESSION_SIZES)[number]

export const OUTCOMES = ['correct', 'correct_form', 'alternative', 'typo', 'incorrect', 'dont_know'] as const
export type Outcome = (typeof OUTCOMES)[number]

export const RATINGS = ['again', 'hard', 'good'] as const
export type Rating = (typeof RATINGS)[number]

export const LIFECYCLES = ['active', 'suspended', 'needs_translation'] as const
export type Lifecycle = (typeof LIFECYCLES)[number]

export const LEARNING_STATES = ['new', 'learning', 'well_learned'] as const
export type LearningState = (typeof LEARNING_STATES)[number]
