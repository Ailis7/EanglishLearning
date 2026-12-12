import { z } from 'zod'

// API_SPEC §4 Reading sessions (BR-OCC-03/04): metadata of an opened PDF, never the file.

export const readingSessionIdParamsSchema = z.object({
  id: z.coerce.number().int().min(1).max(2_147_483_647),
})

export const createReadingSessionBodySchema = z.strictObject({
  /** PDF.js `fingerprints[0]` (a hex string). */
  pdfFingerprint: z.string().trim().min(1).max(200),
  fileName: z.string().trim().min(1).max(255),
  pageCount: z.number().int().min(1).max(100_000),
  fileSize: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
})
export type CreateReadingSessionBody = z.infer<typeof createReadingSessionBodySchema>

export const readingSessionSchema = z.object({
  id: z.number().int(),
  pdfFingerprint: z.string(),
  fileName: z.string(),
  pageCount: z.number().int(),
  /** Words with at least one occurrence in a PDF with this fingerprint (BR-OCC-04). */
  wordsInDocument: z.number().int(),
})
export type ReadingSession = z.infer<typeof readingSessionSchema>
