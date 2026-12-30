import type Database from 'better-sqlite3'
import type { MediaType, UserStatus } from '@shared/contracts'

export interface ProgressAdvance {
  workId: string
  title: string
  occurredAt: string
  from: number
  to: number
}

export interface ProgressAdvanceFilter {
  /** `null` começa no primeiro registro. */
  start: Date | null
  /** Exclusivo. */
  end: Date
  mediaType?: MediaType
  status?: UserStatus
}

/** Avanços de progresso que continuam valendo, do mais antigo ao mais recente. Obras na Lixeira ficam de fora. */
export function readProgressAdvances(db: Database.Database, { start, end, mediaType, status }: ProgressAdvanceFilter): ProgressAdvance[] {
  return db.prepare(`
    SELECT h.work_id AS workId, w.title, h.occurred_at AS occurredAt,
      h.old_chapter_number AS "from", h.new_chapter_number AS "to"
    FROM reading_history h JOIN works w ON w.id = h.work_id
    WHERE w.deleted_at IS NULL AND h.event_type = 'progress_update'
      AND h.new_chapter_number > h.old_chapter_number
      ${start ? 'AND julianday(h.occurred_at) >= julianday(@start)' : ''} AND julianday(h.occurred_at) < julianday(@end)
      ${mediaType ? 'AND w.media_type = @mediaType' : ''} ${status ? 'AND w.user_status = @status' : ''}
      AND h.id NOT IN (
        SELECT reverts_history_id FROM reading_history WHERE event_type = 'undo' AND reverts_history_id IS NOT NULL
      )
    ORDER BY julianday(h.occurred_at), h.created_at, h.rowid
  `).all({ start: start?.toISOString() ?? null, end: end.toISOString(), mediaType: mediaType ?? null, status: status ?? null }) as ProgressAdvance[]
}

export function readProgressYears(db: Database.Database): number[] {
  return (db.prepare(`
    SELECT DISTINCT CAST(strftime('%Y', occurred_at, 'localtime') AS INTEGER) AS year
    FROM reading_history WHERE event_type = 'progress_update' ORDER BY year DESC
  `).all() as Array<{ year: number }>).map(({ year }) => year)
}
