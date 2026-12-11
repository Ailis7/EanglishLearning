import { z } from 'zod'

// API_SPEC §1
export const ERROR_CODES = [
  'VALIDATION_ERROR',
  'NOT_FOUND',
  'CONFLICT',
  'SESSION_NOT_ACTIVE',
  'ITEM_NOT_CURRENT',
  'IDEMPOTENCY_KEY_REUSED',
  'NO_ELIGIBLE_CARDS',
  'SELECTION_TOO_LONG',
  'DICTIONARY_NOT_IMPORTED',
  'HOST_NOT_ALLOWED',
  'ORIGIN_NOT_ALLOWED',
  'UNSUPPORTED_MEDIA_TYPE',
  'PAYLOAD_TOO_LARGE',
  'INTERNAL',
] as const
export type ErrorCode = (typeof ERROR_CODES)[number]

export const problemSchema = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int(),
  code: z.enum(ERROR_CODES),
  detail: z.string().optional(),
  errors: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
})
export type Problem = z.infer<typeof problemSchema>
