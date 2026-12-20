import type Database from 'better-sqlite3'
import type { SeriesPageEvidence } from '@shared/series-page'

interface SeriesPageRow {
  source_id: string
  input_url: string
  page_url: string | null
  state: 'resolved' | 'unresolved'
  evidence: SeriesPageEvidence | null
  resolved_at: string
}

export interface StoredSeriesPage {
  sourceId: string
  /** Endereço cadastrado que originou o resultado; se a fonte mudar, ele deixa de valer. */
  inputUrl: string
  pageUrl: string | null
  state: 'resolved' | 'unresolved'
  evidence: SeriesPageEvidence | null
  resolvedAt: string
}

export class SeriesPageRepository {
  constructor(private readonly db: Database.Database) {}

  listAll(): StoredSeriesPage[] {
    return (this.db.prepare('SELECT * FROM source_series_pages').all() as SeriesPageRow[]).map(toStored)
  }

  get(sourceId: string): StoredSeriesPage | null {
    const row = this.db.prepare('SELECT * FROM source_series_pages WHERE source_id = ?').get(sourceId) as SeriesPageRow | undefined
    return row ? toStored(row) : null
  }

  save(page: StoredSeriesPage): void {
    this.db.prepare(`
      INSERT INTO source_series_pages (source_id, input_url, page_url, state, evidence, resolved_at)
      VALUES (@sourceId, @inputUrl, @pageUrl, @state, @evidence, @resolvedAt)
      ON CONFLICT(source_id) DO UPDATE SET
        input_url = excluded.input_url, page_url = excluded.page_url, state = excluded.state,
        evidence = excluded.evidence, resolved_at = excluded.resolved_at
    `).run(page)
  }
}

function toStored(row: SeriesPageRow): StoredSeriesPage {
  return { sourceId: row.source_id, inputUrl: row.input_url, pageUrl: row.page_url, state: row.state, evidence: row.evidence, resolvedAt: row.resolved_at }
}
