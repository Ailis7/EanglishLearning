/** Server time source (ARCHITECTURE §4). Services never call `new Date()` directly. */
export interface Clock {
  now(): Date
}

export const systemClock: Clock = { now: () => new Date() }

/** Settable clock used by tests through POST /api/test/clock (API_SPEC §10). */
export class TestClock implements Clock {
  private fixed: Date | null = null
  now(): Date {
    return this.fixed ? new Date(this.fixed.getTime()) : new Date()
  }
  set(value: Date | null): void {
    this.fixed = value
  }
}
