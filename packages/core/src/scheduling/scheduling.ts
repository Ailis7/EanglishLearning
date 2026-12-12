import type { LearningState } from '@el/contracts'
import { DefaultScheduler } from 'ts-fsrs'

/**
 * ts-fsrs adapter (BR-FSRS, ADR-0005). The rest of the code sees only `CardFields`, a plain mirror of the `card`
 * table, so a later ts-fsrs or FSRS version change stays inside this file.
 */
export interface CardFields {
  /** 0 New, 2 Review (1 Learning / 3 Relearning are unused with empty steps). */
  state: number
  scheduleStatus: 'new' | 'learning' | 'review'
  dueAt: Date
  stability: number
  difficulty: number
  scheduledDays: number
  learningStep: number
  reps: number
  lapses: number
  lastReviewAt: Date | null
}

export const FSRS_MODEL = 'FSRS-6'
/** BR-STAT-02 [D3] */
export const WELL_LEARNED_STABILITY_DAYS = 21
export const WELL_LEARNED_MIN_RETRIEVABILITY = 0.8

async function buildScheduler(enableFuzz: boolean) {
  // BR-FSRS-01: FSRS-6 pinned, no learning steps (the app's retry round replaces them).
  return DefaultScheduler({
    version: 'FSRS-6',
    desiredRetention: 0.9,
    learningSteps: [],
    relearningSteps: [],
    enableShortTerm: true,
    enableFuzz,
    maximumInterval: 36500,
  })
}

export type Scheduler = Awaited<ReturnType<typeof buildScheduler>>

/** Created once at server start (async in ts-fsrs 6). Tests pass `enableFuzz: false` (AGENTS.md §7). */
export async function createScheduler(opts: { enableFuzz?: boolean } = {}): Promise<Scheduler> {
  return buildScheduler(opts.enableFuzz ?? true)
}

type FsrsCard = ReturnType<Scheduler['newCard']>

function toFields(c: FsrsCard): CardFields {
  return {
    state: c.state,
    scheduleStatus: c.scheduleStatus as CardFields['scheduleStatus'],
    dueAt: c.dueAt,
    stability: c.stability,
    difficulty: c.difficulty,
    scheduledDays: c.scheduledDays,
    learningStep: c.learningStep,
    reps: c.reps,
    lapses: c.lapses,
    lastReviewAt: c.lastReviewAt,
  }
}

function toFsrs(fields: CardFields, cardId: number): Parameters<Scheduler['forget']>[0]['card'] {
  // The database guarantees the enum ranges (CHECK constraints), so the casts are safe.
  return {
    ...fields,
    state: fields.state as FsrsCard['state'],
    scheduleStatus: fields.scheduleStatus as FsrsCard['scheduleStatus'],
    cardId,
  }
}

/** BR-FSRS-05: FSRS fields of a new card (stability 0, difficulty 0, state New, due now). */
export function newCard(scheduler: Scheduler, opts: { now: Date; cardId: number }): CardFields {
  return toFields(scheduler.newCard({ now: opts.now, cardId: opts.cardId }))
}

/** BR-VOC-08: "Reset progress" re-initialises the card to New. `now` is clamped as in BR-FSRS-07. */
export function forgetCard(
  scheduler: Scheduler,
  card: CardFields,
  opts: { now: Date; cardId: number },
): CardFields {
  const now = clampToLastReview(card, opts.now)
  return toFields(scheduler.forget({ card: toFsrs(card, opts.cardId), now }))
}

/** BR-FSRS-07: if the clock moved back, `now` is clamped to the last review. */
export function clampToLastReview(card: CardFields, now: Date): Date {
  return card.lastReviewAt !== null && now < card.lastReviewAt ? card.lastReviewAt : now
}

/**
 * BR-FSRS-08: recall probability R(now), with elapsed days counted like the scheduler (UTC calendar days for FSRS-6).
 * Undefined (null) for New cards.
 */
export function retrievability(scheduler: Scheduler, card: CardFields, now: Date): number | null {
  if (card.state === 0 || card.lastReviewAt === null) return null
  const at = clampToLastReview(card, now)
  const elapsed = Math.max(0, scheduler.chrono.difference(card.lastReviewAt, at))
  return scheduler.model.forgettingCurve({ stability: card.stability, difficulty: card.difficulty }, elapsed)
}

/** BR-STAT-02/03: learning state of a word from its `ru_en` card (ADR-0006). */
export function learningState(scheduler: Scheduler, ruEnCard: CardFields, now: Date): LearningState {
  if (ruEnCard.state === 0) return 'new'
  const r = retrievability(scheduler, ruEnCard, now)
  return ruEnCard.stability >= WELL_LEARNED_STABILITY_DAYS &&
    r !== null &&
    r >= WELL_LEARNED_MIN_RETRIEVABILITY
    ? 'well_learned'
    : 'learning'
}
