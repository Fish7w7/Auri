import Database from 'better-sqlite3'
import { AliasRepository } from '@main/database/repositories/alias-repository'
import { ChapterCheckRepository } from '@main/database/repositories/chapter-check-repository'
import { CollectionRepository } from '@main/database/repositories/collection-repository'
import { CreatorRepository } from '@main/database/repositories/creator-repository'
import { ExternalRefRepository } from '@main/database/repositories/external-ref-repository'
import { GenreRepository } from '@main/database/repositories/genre-repository'
import { HistoryRepository } from '@main/database/repositories/history-repository'
import { MetadataOverrideRepository } from '@main/database/repositories/metadata-override-repository'
import { SourceRepository } from '@main/database/repositories/source-repository'
import { TagRepository } from '@main/database/repositories/tag-repository'
import { WorkRepository } from '@main/database/repositories/work-repository'
import { createMigrations } from '@main/database/migrations'
import { MigrationRunner } from '@main/database/migrations/migration-runner'
import { ChapterTrackingService } from '@main/services/chapter-tracking/chapter-tracking-service'
import type { PageTransport } from '@main/services/url-metadata/types'
import { LibraryService } from '@main/services/library-service'
import { ProgressService } from '@main/services/progress-service'
import { SourceService } from '@main/services/source-service'
import { WorkService } from '@main/services/work-service'
import { WorkDetailsService } from '@main/services/work-details-service'
import { BulkLibraryService } from '@main/services/bulk-library-service'
import { TestLogger } from './test-logger'
import { SourceIdentityService } from '@main/services/source-identity-service'
import { WorkContextService } from '@main/services/work-context-service'
import { WorkEquivalenceService } from '@main/services/work-equivalence-service'
import { WorkResolutionRepository } from '@main/database/repositories/work-resolution-repository'
import { WorkMergeService } from '@main/services/work-merge-service'
import { WorkEnrichmentService } from '@main/services/enrichment/work-enrichment-service'
import { appSettingsSchema } from '@shared/schemas/settings'

const offlineTransport: PageTransport = {
  request: async () => { throw new Error('Este teste não deveria acessar a rede.') }
}

export function createDomainFixture(databasePath = ':memory:', chapterTransport: PageTransport = offlineTransport) {
  const db = new Database(databasePath)
  db.pragma('foreign_keys = ON')
  new MigrationRunner(db, new TestLogger(), createMigrations(db)).run()

  let timestamp = Date.parse('2026-08-17T16:41:32.218Z')
  const clock = () => new Date(timestamp++).toISOString()

  const repositories = {
    works: new WorkRepository(db),
    aliases: new AliasRepository(db),
    externalRefs: new ExternalRefRepository(db),
    history: new HistoryRepository(db),
    sources: new SourceRepository(db),
    creators: new CreatorRepository(db),
    genres: new GenreRepository(db),
    tags: new TagRepository(db),
    collections: new CollectionRepository(db),
    overrides: new MetadataOverrideRepository(db),
    chapterChecks: new ChapterCheckRepository(db)
  }

  const sourceIdentity = new SourceIdentityService(repositories.sources, repositories.works, repositories.history)
  const workContext = new WorkContextService(repositories.works, repositories.sources, sourceIdentity)
  const workEquivalence = new WorkEquivalenceService(new WorkResolutionRepository(db))
  let settingsState = appSettingsSchema.parse({})
  const settings = {
    getSettings: () => settingsState,
    updateSettings: (input: { recentWorkIds: string[] }) => {
      settingsState = appSettingsSchema.parse({ ...settingsState, ...input })
      return settingsState
    }
  }
  const chapters = new ChapterTrackingService(
    repositories.works, repositories.sources, repositories.chapterChecks, chapterTransport, new TestLogger(),
    { clock, requestIntervalMs: 0 }
  )
  const services = {
    chapters,
    enrichment: new WorkEnrichmentService(db, repositories, chapters, chapterTransport, new TestLogger(), { clock, requestIntervalMs: 0 }),
    sourceIdentity,
    workContext,
    workEquivalence,
    settings,
    works: new WorkService(
      db,
      {
        works: repositories.works,
        aliases: repositories.aliases,
        externalRefs: repositories.externalRefs,
        history: repositories.history,
        overrides: repositories.overrides
      },
      workEquivalence,
      clock
    ),
    progress: new ProgressService(
      db,
      repositories.works,
      repositories.history,
      repositories.sources,
      clock
    ),
    sources: new SourceService(db, repositories.sources, repositories.works, sourceIdentity, clock),
    library: new LibraryService(repositories.works, repositories.collections, repositories.sources, chapters),
    bulk: new BulkLibraryService(db, {
      works: repositories.works,
      tags: repositories.tags,
      collections: repositories.collections
    }, clock),
    details: undefined as unknown as WorkDetailsService,
    workMerge: undefined as unknown as WorkMergeService
  }

  services.details = new WorkDetailsService(db, {
    works: repositories.works, aliases: repositories.aliases, creators: repositories.creators,
    genres: repositories.genres, tags: repositories.tags, collections: repositories.collections,
    sources: repositories.sources, overrides: repositories.overrides, externalRefs: repositories.externalRefs
  }, services.works, services.sources, services.progress, clock)
  services.workMerge = new WorkMergeService(db, {
    works: repositories.works,
    sources: repositories.sources,
    overrides: repositories.overrides
  }, sourceIdentity, settings, undefined, clock)

  return { db, clock, repositories, services }
}

export function createMinimalWork(
  fixture: ReturnType<typeof createDomainFixture>,
  title = 'Nano Machine',
  chapter?: string
) {
  return fixture.services.works.createWork({
    title,
    mediaType: 'manhwa',
    userStatus: 'reading',
    ...(chapter ? { chapter } : {})
  })
}
