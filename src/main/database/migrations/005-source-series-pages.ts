import type Database from 'better-sqlite3'
import type { Migration } from '@shared/types/database'

/** Página da obra resolvida para cada fonte, sem alterar o endereço cadastrado. */
export function createSourceSeriesPagesMigration(db: Database.Database): Migration {
  return {
    version: 5,
    name: '005_source_series_pages',
    up() {
      db.exec(`
        CREATE TABLE source_series_pages (
          source_id TEXT PRIMARY KEY,
          input_url TEXT NOT NULL,
          page_url TEXT,
          state TEXT NOT NULL CHECK (state IN ('resolved', 'unresolved')),
          evidence TEXT,
          resolved_at TEXT NOT NULL,
          CHECK ((state = 'resolved') = (page_url IS NOT NULL)),
          FOREIGN KEY (source_id) REFERENCES sources(id) ON DELETE CASCADE
        ) STRICT;
      `)
    }
  }
}
