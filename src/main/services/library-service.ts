import { writeFile } from 'node:fs/promises'
import type {
  HomeData,
  HomeRequest,
  LibraryQuery,
  LibrarySummary,
  ReadingRetrospective,
  ReadingStatistics,
  RetrospectivePosterRequest,
  ListWorksRequest,
  SearchLibraryRequest
} from '@shared/contracts'
import { homeRequestSchema, libraryQuerySchema, listWorksSchema, searchLibrarySchema } from '@shared/schemas/domain'
import { readingStatisticsSchema } from '@shared/schemas/reading-statistics'
import { retrospectivePosterSchema, retrospectiveRequestSchema } from '@shared/schemas/retrospective'
import { isRetrospectiveOpen } from '@shared/retrospective'
import type { Source, Work } from '@shared/types/domain'
import { summarizeReadingSources } from '@shared/reading-sources'
import { normalizeSearchText } from '@shared/utils/normalize-search-text'
import type { WorkRepository } from '../database/repositories/work-repository'
import type { CollectionRepository } from '../database/repositories/collection-repository'
import type { SourceRepository } from '../database/repositories/source-repository'
import type { ChapterTrackingService } from './chapter-tracking/chapter-tracking-service'
import { buildRetrospective } from './reading-retrospective'
import { statisticsStart, summarizeReading } from './reading-statistics'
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
    const { workIds, ...query } = this.normalizeQuery(request ?? {})
    return onlyWorks(this.works.queryActive(query), workIds)
  }

  searchWorks(input: unknown): Work[] {
    const request = parseDomainInput(searchLibrarySchema, input) as SearchLibraryRequest
    const normalizedQuery = normalizeSearchText(request.query)
    const { query: _query, recentWorkIds, ...filters } = request
    const { pendingChapters, workIds, limit, ...rest } = this.normalizeQuery({ ...filters, search: normalizedQuery })
    if (!pendingChapters && !workIds) return this.works.searchActive(normalizedQuery, recentWorkIds, { ...rest, limit })
    const found = onlyWorks(this.works.searchActive(normalizedQuery, recentWorkIds, rest), workIds)
    return (pendingChapters ? this.chapterTracking.selectWorks(found, { minimum: pendingChapters }) : found).slice(0, limit)
  }

  queryWorks(input?: unknown): Work[] {
    const { pendingChapters, workIds, sort, limit, ...rest } = this.normalizeQuery(parseDomainInput(libraryQuerySchema, input ?? {}) as LibraryQuery)
    if (!pendingChapters && !workIds && sort !== 'pending_desc') return this.works.queryActive({ ...rest, sort, limit })
    // A contagem vem dos resultados salvos de cada fonte; filtro e ordenação acontecem depois da consulta.
    const works = onlyWorks(this.works.queryActive({ ...rest, sort: sort === 'pending_desc' ? 'last_read_desc' : sort }), workIds)
    if (!pendingChapters && sort !== 'pending_desc') return works.slice(0, limit)
    return this.chapterTracking.selectWorks(works, { minimum: pendingChapters, sortByPending: sort === 'pending_desc' }).slice(0, limit)
  }

  getSummary(): LibrarySummary {
    return this.works.getSummary()
  }

  getStatistics(input: unknown, now = new Date()): ReadingStatistics {
    const { period, groupBy, mediaType, status } = parseDomainInput(readingStatisticsSchema, input)
    const start = statisticsStart(period, now)
    const advances = this.works.listProgressAdvances({ start, end: new Date(now.getTime() + 1), mediaType, status })
    return { library: this.works.getLibraryTotals({ mediaType, status }), ...summarizeReading(advances, groupBy, start, now) }
  }

  getRetrospective(input: unknown, now = new Date()): ReadingRetrospective | null {
    const { year } = parseDomainInput(retrospectiveRequestSchema, input)
    if (!isRetrospectiveOpen(year, now)) return null
    return buildRetrospective(year, this.works.listProgressAdvances({ start: new Date(year, 0, 1), end: new Date(year + 1, 0, 1) }))
  }

  listRetrospectiveYears(now = new Date()): number[] {
    return this.works.listProgressYears().filter((year) => this.getRetrospective({ year }, now) !== null)
  }

  parseRetrospectivePoster(input: unknown): RetrospectivePosterRequest {
    return parseDomainInput(retrospectivePosterSchema, input)
  }

  async saveRetrospectivePoster(path: string, { image }: RetrospectivePosterRequest): Promise<{ path: string }> {
    await writeFile(path, image)
    return { path }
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
      returned: this.chapterTracking.selectWorks(this.works.queryActive({ userStatuses: ['waiting'], hiddenFromHome: false }), { minimum: 1, sortByPending: true }).slice(0, limit),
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

function onlyWorks(works: Work[], workIds: readonly string[] | undefined): Work[] {
  if (!workIds) return works
  const allowed = new Set(workIds)
  return works.filter((work) => allowed.has(work.id))
}
