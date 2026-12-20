import type {
  HomeData,
  HomeRequest,
  LibraryQuery,
  LibrarySummary,
  ListWorksRequest,
  SearchLibraryRequest
} from '@shared/contracts'
import { homeRequestSchema, libraryQuerySchema, listWorksSchema, searchLibrarySchema } from '@shared/schemas/domain'
import { readingStatisticsSchema } from '@shared/schemas/reading-statistics'
import type { Source, Work } from '@shared/types/domain'
import { summarizeReadingSources } from '@shared/reading-sources'
import { normalizeSearchText } from '@shared/utils/normalize-search-text'
import type { WorkRepository } from '../database/repositories/work-repository'
import type { CollectionRepository } from '../database/repositories/collection-repository'
import type { SourceRepository } from '../database/repositories/source-repository'
import type { ChapterTrackingService } from './chapter-tracking/chapter-tracking-service'
import { parseDomainInput } from './service-utils'

export class LibraryService {
  constructor(
    private readonly works: WorkRepository,
    private readonly collections: CollectionRepository,
    private readonly sources: SourceRepository,
    private readonly chapterTracking: ChapterTrackingService
  ) {}

  listWorks(input?: unknown): Work[] {
    const request = parseDomainInput(listWorksSchema, input) as ListWorksRequest
    return this.works.queryActive(this.normalizeQuery(request ?? {}))
  }

  searchWorks(input: unknown): Work[] {
    const request = parseDomainInput(searchLibrarySchema, input) as SearchLibraryRequest
    const normalizedQuery = normalizeSearchText(request.query)
    const { query: _query, recentWorkIds, ...filters } = request
    const { pendingChapters, limit, ...rest } = this.normalizeQuery({ ...filters, search: normalizedQuery })
    if (!pendingChapters) return this.works.searchActive(normalizedQuery, recentWorkIds, { ...rest, limit })
    return this.chapterTracking.selectWorks(this.works.searchActive(normalizedQuery, recentWorkIds, rest), { minimum: pendingChapters }).slice(0, limit)
  }

  queryWorks(input?: unknown): Work[] {
    const { pendingChapters, sort, limit, ...rest } = this.normalizeQuery(parseDomainInput(libraryQuerySchema, input ?? {}) as LibraryQuery)
    if (!pendingChapters && sort !== 'pending_desc') return this.works.queryActive({ ...rest, sort, limit })
    // A contagem vem dos resultados salvos de cada fonte; filtro e ordenação acontecem depois da consulta.
    const works = this.works.queryActive({ ...rest, sort: sort === 'pending_desc' ? 'last_read_desc' : sort })
    return this.chapterTracking.selectWorks(works, { minimum: pendingChapters, sortByPending: sort === 'pending_desc' }).slice(0, limit)
  }

  getSummary(): LibrarySummary {
    return this.works.getSummary()
  }

  getStatistics(input: unknown, now = new Date()) {
    return this.works.getReadingStatistics(parseDomainInput(readingStatisticsSchema, input), now)
  }

  getHome(input?: unknown): HomeData {
    const request = parseDomainInput(homeRequestSchema, input ?? {}) as HomeRequest
    const limit = 8
    const pinnedCollections = request.pinnedCollectionIds.flatMap((id) => {
      const collection = this.collections.findById(id)
      return collection ? [{ collection, works: this.works.queryActive({ collectionIds: [id], hiddenFromHome: false, limit }) }] : []
    })
    const continueReading = this.works.listHomeContinueReading(limit)
    const sourcesByWork = new Map<string, Source[]>()
    for (const source of this.sources.listByWorkIds(continueReading.map((work) => work.id))) {
      const sources = sourcesByWork.get(source.workId) ?? []
      sources.push(source)
      sourcesByWork.set(source.workId, sources)
    }
    return {
      continueReading,
      reading: Object.fromEntries(continueReading.map((work) => [work.id, summarizeReadingSources(sourcesByWork.get(work.id) ?? [], work.lastReadAt)])),
      recent: this.works.listHomeRecent(request.recentWorkIds, limit, request.includeHiddenRecent),
      favorites: this.works.listHomeFavorites(request.recentWorkIds, limit),
      recentlyAdded: this.works.listHomeRecentlyAdded(limit),
      pinnedCollections
    }
  }

  private normalizeQuery(query: LibraryQuery): LibraryQuery {
    return {
      ...query,
      search: query.search ? normalizeSearchText(query.search) : undefined,
      sort: query.sort ?? 'last_read_desc'
    }
  }
}
