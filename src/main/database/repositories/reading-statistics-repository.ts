import type Database from 'better-sqlite3'
import type { MediaType, ReadingStatistics, ReadingStatisticsRequest, UserStatus } from '@shared/contracts'

type LibraryRow = { mediaType: MediaType; status: UserStatus; count: number; notStarted: number }

export function readLibraryTotals(db: Database.Database, { mediaType, status }: Pick<ReadingStatisticsRequest, 'mediaType' | 'status'>): ReadingStatistics['library'] {
  const library: ReadingStatistics['library'] = { total: 0, completed: 0, inProgress: 0, notStarted: 0, byStatus: {}, byMediaType: {} }
  const rows = db.prepare(`
    SELECT media_type AS mediaType, user_status AS status, count(*) AS count,
      sum(user_status = 'want_to_read' AND last_read_chapter_label IS NULL) AS notStarted
    FROM works
    WHERE deleted_at IS NULL ${mediaType ? 'AND media_type = @mediaType' : ''} ${status ? 'AND user_status = @status' : ''}
    GROUP BY media_type, user_status
  `).all({ mediaType: mediaType ?? null, status: status ?? null }) as LibraryRow[]
  for (const row of rows) {
    library.total += row.count
    library.notStarted += row.notStarted
    library.byStatus[row.status] = (library.byStatus[row.status] ?? 0) + row.count
    library.byMediaType[row.mediaType] = (library.byMediaType[row.mediaType] ?? 0) + row.count
  }
  library.completed = library.byStatus.completed ?? 0
  library.inProgress = (library.byStatus.reading ?? 0) + (library.byStatus.paused ?? 0) + (library.byStatus.waiting ?? 0)
  return library
}
