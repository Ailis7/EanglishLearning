/**
 * BR-FSRS-07: if the clock moved back (now < last review), scheduling uses the last review time instead,
 * so elapsed time is never negative.
 */
export function clampNow(now: Date, lastReviewAt: Date | null): Date {
  if (lastReviewAt !== null && now.getTime() < lastReviewAt.getTime()) return new Date(lastReviewAt.getTime())
  return now
}
