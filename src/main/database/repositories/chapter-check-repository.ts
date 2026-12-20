import type Database from 'better-sqlite3'
import type { ChapterCheckFailure, PublishedChapter } from '@shared/chapter-tracking'

interface ChapterCheckRow {
  source_id: string
  series_url: string
  chapters: string | null
  checked_at: string | null
  attempted_at: string
  failure: ChapterCheckFailure | null
}

export interface ChapterCheck {
  sourceId: string
  /** Endereço da obra consultado; um resultado só vale enquanto a fonte apontar para ele. */
  seriesUrl: string
  chapters: PublishedChapter[] | null
  checkedAt: string | null
  attemptedAt: string
  failure: ChapterCheckFailure | null
}

export class ChapterCheckRepository {
  private readonly parsed = new Map<string, { json: string; chapters: PublishedChapter[] }>()

  constructor(private readonly db: Database.Database) {}

  listAll(): ChapterCheck[] {
    const rows = this.db.prepare('SELECT * FROM source_chapter_checks').all() as ChapterCheckRow[]
    return rows.map((row) => ({
      sourceId: row.source_id,
      seriesUrl: row.series_url,
      chapters: row.chapters === null ? null : this.parse(row.source_id, row.chapters),
      checkedAt: row.checked_at,
      attemptedAt: row.attempted_at,
      failure: row.failure
    }))
  }

  saveSuccess(sourceId: string, seriesUrl: string, chapters: readonly PublishedChapter[], at: string): void {
    this.db.prepare(`
      INSERT INTO source_chapter_checks (source_id, series_url, chapters, checked_at, attempted_at, failure)
      VALUES (@sourceId, @seriesUrl, @chapters, @at, @at, NULL)
      ON CONFLICT(source_id) DO UPDATE SET
        series_url = excluded.series_url, chapters = excluded.chapters,
        checked_at = excluded.checked_at, attempted_at = excluded.attempted_at, failure = NULL
    `).run({ sourceId, seriesUrl, chapters: JSON.stringify(chapters), at })
  }

  /** Preserva a última lista confirmada, desde que ela seja do mesmo endereço. */
  saveFailure(sourceId: string, seriesUrl: string, failure: ChapterCheckFailure, at: string): void {
    this.db.prepare(`
      INSERT INTO source_chapter_checks (source_id, series_url, chapters, checked_at, attempted_at, failure)
      VALUES (@sourceId, @seriesUrl, NULL, NULL, @at, @failure)
      ON CONFLICT(source_id) DO UPDATE SET
        chapters = CASE WHEN series_url = excluded.series_url THEN chapters END,
        checked_at = CASE WHEN series_url = excluded.series_url THEN checked_at END,
        series_url = excluded.series_url, attempted_at = excluded.attempted_at, failure = excluded.failure
    `).run({ sourceId, seriesUrl, failure, at })
  }

  private parse(sourceId: string, json: string): PublishedChapter[] {
    const cached = this.parsed.get(sourceId)
    if (cached?.json === json) return cached.chapters
    const chapters = JSON.parse(json) as PublishedChapter[]
    this.parsed.set(sourceId, { json, chapters })
    return chapters
  }
}
