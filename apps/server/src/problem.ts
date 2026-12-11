import type { ErrorCode, Problem } from '@el/contracts'

/** Error carrying an API error code; rendered as problem+json by the error handler (API_SPEC §1). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    readonly title: string,
    readonly detail?: string,
    readonly extra?: Record<string, unknown>,
  ) {
    super(detail ?? title)
  }
}

export function problem(
  status: number,
  code: ErrorCode,
  title: string,
  detail?: string,
  errors?: Problem['errors'],
): Problem {
  return {
    type: 'about:blank',
    title,
    status,
    code,
    ...(detail === undefined ? {} : { detail }),
    ...(errors === undefined ? {} : { errors }),
  }
}
