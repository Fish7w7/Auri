import type Database from 'better-sqlite3'
import type { Migration } from '@shared/types/database'

export function createSourceChapterChecksMigration(db: Database.Database): Migration {
  return {
    version: 4,
    name: '004_source_chapter_checks',
    up() {
      db.exec(`
        CREATE TABLE source_chapter_checks (
          source_id TEXT PRIMARY KEY,
          series_url TEXT NOT NULL,
          chapters TEXT,
          checked_at TEXT,
          attempted_at TEXT NOT NULL,
          failure TEXT,
          CHECK ((chapters IS NULL) = (checked_at IS NULL)),
          FOREIGN KEY (source_id) REFERENCES sources(id) ON DELETE CASCADE
        ) STRICT;
      `)
    }
  }
}
