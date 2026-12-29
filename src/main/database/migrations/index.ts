import type Database from 'better-sqlite3'
import type { Migration } from '@shared/types/database'
import { createInitialSchemaMigration } from './001-initial-schema'
import { createHiddenFromHomeMigration } from './002-hidden-from-home'
import { createSourceSearchMigration } from './003-source-search'
import { createSourceChapterChecksMigration } from './004-source-chapter-checks'
import { createSourceSeriesPagesMigration } from './005-source-series-pages'
import { createCleanPageTitlesMigration } from './006-clean-page-titles'
export { SUPPORTED_SCHEMA_VERSION } from '@shared/constants/schema-compatibility'

export function createMigrations(db: Database.Database): readonly Migration[] {
  return [
    createInitialSchemaMigration(db),
    createHiddenFromHomeMigration(db),
    createSourceSearchMigration(db),
    createSourceChapterChecksMigration(db),
    createSourceSeriesPagesMigration(db),
    createCleanPageTitlesMigration(db)
  ]
}
