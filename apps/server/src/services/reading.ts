import type { CreateReadingSessionBody, ReadingSession } from '@el/contracts'
import {
  countWordsInDocument,
  findReadingSession,
  insertReadingSession,
  type DbPool,
  type ReadingSessionRow,
} from '@el/db'
import { ApiError } from '../problem.js'

export interface ReadingDeps {
  pool: DbPool
  now: () => Date
}

async function view(deps: ReadingDeps, row: ReadingSessionRow): Promise<ReadingSession> {
  return { ...row, wordsInDocument: await countWordsInDocument(deps.pool, row.pdfFingerprint) }
}

/** POST /api/reading-sessions (BR-OCC-03): created each time a PDF is opened. */
export async function createReadingSession(
  deps: ReadingDeps,
  body: CreateReadingSessionBody,
): Promise<ReadingSession> {
  return view(deps, await insertReadingSession(deps.pool, { ...body, now: deps.now() }))
}

/** GET /api/reading-sessions/:id: restores the current PDF after a reload (BR-OCC-04). */
export async function getReadingSession(deps: ReadingDeps, id: number): Promise<ReadingSession> {
  const row = await findReadingSession(deps.pool, id)
  if (row === null) throw new ApiError(404, 'NOT_FOUND', 'Not found', 'Reading session not found')
  return view(deps, row)
}
