import { z } from 'zod'

export const healthResponseSchema = z.object({
  status: z.enum(['ok', 'error']),
  db: z.enum(['ok', 'error']),
  dictionary: z.object({ imported: z.boolean() }),
})
export type HealthResponse = z.infer<typeof healthResponseSchema>
