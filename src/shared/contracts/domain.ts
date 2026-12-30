import type { z } from 'zod'
import type {
  createSourceSchema,
  createAliasSchema,
  updateAliasSchema,
  createCreatorSchema,
  updateCreatorSchema,
  createGenreSchema,
  createTagSchema,
  createCollectionSchema,
  updateCollectionSchema,
  detailedCreateWorkSchema,
  detailedUpdateWorkSchema,
  aliasIdSchema,
  creatorIdSchema,
  genreWorkSchema,
  tagWorkSchema,
  collectionWorkSchema,
  collectionIdSchema,
  bulkStatusSchema,
  bulkFavoriteSchema,
  bulkHomeVisibilitySchema,
  bulkTagSchema,
  bulkCollectionSchema,
  bulkTrashSchema,
  remoteCoverSchema,
  openExternalSchema,
  createWorkSchema,
  historyIdSchema,
  listWorksSchema,
  numericProgressActionSchema,
  searchLibrarySchema,
  homeRequestSchema,
  libraryQuerySchema,
  sourceIdSchema,
  updateProgressSchema,
  updateSourceSchema,
  updateWorkSchema,
  workIdSchema,
  workMergeConflictFieldSchema,
  workMergePreviewSchema,
  workMergeExecuteSchema,
  workCreationReviewSchema,
  reviewedSourceSchema
} from '@shared/schemas/domain'
import type { ChaptersApi } from '@shared/chapter-tracking'
import type { SeriesPage, SeriesPagesRequest } from '@shared/series-page'
import type {
  ChapterProgress,
  Alias,
  Collection,
  Creator,
  Genre,
  MetadataOverride,
  ExternalRef,
  ReadingHistory,
  Source,
  SuspiciousProgressReason,
  Tag,
  Work
} from '@shared/types/domain'

export type CreateWorkRequest = z.infer<typeof createWorkSchema>
export type UpdateWorkRequest = z.infer<typeof updateWorkSchema>
export type WorkIdRequest = z.infer<typeof workIdSchema>
export type CreateSourceRequest = z.infer<typeof createSourceSchema>
export type UpdateSourceRequest = z.infer<typeof updateSourceSchema>
export type SourceIdRequest = z.infer<typeof sourceIdSchema>
export type UpdateProgressRequest = z.infer<typeof updateProgressSchema>
export type NumericProgressActionRequest = z.infer<typeof numericProgressActionSchema>
export type HistoryIdRequest = z.infer<typeof historyIdSchema>
export type ListWorksRequest = z.infer<typeof listWorksSchema>
export type SearchLibraryRequest = z.infer<typeof searchLibrarySchema>
export type HomeRequest = z.infer<typeof homeRequestSchema>
export type LibraryQuery = z.infer<typeof libraryQuerySchema>
export type CreateAliasRequest = z.infer<typeof createAliasSchema>
export type UpdateAliasRequest = z.infer<typeof updateAliasSchema>
export type CreateCreatorRequest = z.infer<typeof createCreatorSchema>
export type UpdateCreatorRequest = z.infer<typeof updateCreatorSchema>
export type CreateGenreRequest = z.infer<typeof createGenreSchema>
export type CreateTagRequest = z.infer<typeof createTagSchema>
export type CreateCollectionRequest = z.infer<typeof createCollectionSchema>
export type UpdateCollectionRequest = z.infer<typeof updateCollectionSchema>
export type DetailedCreateWorkRequest = z.infer<typeof detailedCreateWorkSchema>
export type WorkCreationReviewRequest = z.infer<typeof workCreationReviewSchema>
export type ReviewedSourceRequest = z.infer<typeof reviewedSourceSchema>
export interface WorkCreationReview {
  candidates: Array<{ work: Work; sources: Source[]; canAddSource: boolean; identityConflict: boolean; reasons: string[] }>
  canKeepSeparate: boolean
}
export type DetailedUpdateWorkRequest = z.infer<typeof detailedUpdateWorkSchema>
export type AliasIdRequest = z.infer<typeof aliasIdSchema>
export type CreatorIdRequest = z.infer<typeof creatorIdSchema>
export type GenreWorkRequest = z.infer<typeof genreWorkSchema>
export type TagWorkRequest = z.infer<typeof tagWorkSchema>
export type CollectionWorkRequest = z.infer<typeof collectionWorkSchema>
export type CollectionIdRequest = z.infer<typeof collectionIdSchema>
export type RemoteCoverRequest = z.infer<typeof remoteCoverSchema>
export type OpenExternalRequest = z.infer<typeof openExternalSchema>
export type BulkStatusRequest = z.infer<typeof bulkStatusSchema>
export type BulkFavoriteRequest = z.infer<typeof bulkFavoriteSchema>
export type BulkHomeVisibilityRequest = z.infer<typeof bulkHomeVisibilitySchema>
export type BulkTagRequest = z.infer<typeof bulkTagSchema>
export type BulkCollectionRequest = z.infer<typeof bulkCollectionSchema>
export type BulkTrashRequest = z.infer<typeof bulkTrashSchema>
export type WorkMergeConflictField = z.infer<typeof workMergeConflictFieldSchema>
export type WorkMergePreviewRequest = z.infer<typeof workMergePreviewSchema>
export type WorkMergeExecuteRequest = z.infer<typeof workMergeExecuteSchema>

export interface WorkMergeConflict {
  field: WorkMergeConflictField
  label: string
  primaryValue: string
  secondaryValue: string
  defaultWorkId: string
}

export interface WorkMergeBlocker {
  code: 'EXTERNAL_ID_CONFLICT' | 'SOURCE_IDENTITY_AMBIGUOUS'
  message: string
}

export interface WorkMergePreview {
  primary: Work
  secondary: Work
  totals: Record<'sources' | 'aliases' | 'externalRefs' | 'creators' | 'genres' | 'tags' | 'collections' | 'history', number>
  aliasesToAdd: string[]
  automaticActions: string[]
  conflicts: WorkMergeConflict[]
  blockers: WorkMergeBlocker[]
  preferredSourceOptions: Array<{ id: string; name: string; workId: string }>
  defaultPreferredSourceId: string | null
}

export interface WorkMergeResult {
  work: Work
  removedWorkId: string
}

export interface BulkOperationResult {
  affectedIds: string[]
}

export interface WorkDetails {
  work: Work
  aliases: Alias[]
  creators: Creator[]
  genres: Genre[]
  tags: Tag[]
  collections: Collection[]
  allCollections: Collection[]
  sources: Source[]
  metadataOverrides: MetadataOverride[]
  externalRefs: ExternalRef[]
}

export interface LibrarySummary {
  total: number
  favorite: number
  byStatus: Record<import('@shared/types/domain').UserStatus, number>
}

export interface LibrarySourceEntry {
  source: Source
  workTitle: string
}

export interface HomeData {
  continueReading: Work[]
  /** Obras em Esperando que já têm capítulo confirmado depois do progresso. */
  returned: Work[]
  reading: Record<string, HomeReadingDetails>
  recent: Work[]
  favorites: Work[]
  recentlyAdded: Work[]
  pinnedCollections: Array<{ collection: Collection; works: Work[] }>
}

export interface HomeReadingDetails {
  lastSource: string | null
  lastActivityAt: string | null
  sourceCount: number
}

export interface ProgressState {
  workId: string
  chapter: ChapterProgress | null
  lastReadAt: string | null
}

export type ProgressUpdateResult =
  | {
      applied: true
      progress: ProgressState
      history: ReadingHistory
      requiresConfirmation: false
    }
  | {
      applied: false
      progress: ProgressState
      requestedChapter: ChapterProgress
      requiresConfirmation: true
      reason: SuspiciousProgressReason
    }

export interface DomainApi {
  bulk: {
    setStatus(request: BulkStatusRequest): Promise<BulkOperationResult>
    setFavorite(request: BulkFavoriteRequest): Promise<BulkOperationResult>
    setHomeVisibility(request: BulkHomeVisibilityRequest): Promise<BulkOperationResult>
    addTag(request: BulkTagRequest): Promise<BulkOperationResult>
    removeTag(request: BulkTagRequest): Promise<BulkOperationResult>
    addCollection(request: BulkCollectionRequest): Promise<BulkOperationResult>
    removeCollection(request: BulkCollectionRequest): Promise<BulkOperationResult>
    moveToTrash(request: BulkTrashRequest): Promise<BulkOperationResult>
  }
  works: {
    create(request: CreateWorkRequest): Promise<Work>
    createDetailed(request: DetailedCreateWorkRequest): Promise<WorkDetails>
    previewCreate(request: WorkCreationReviewRequest): Promise<WorkCreationReview>
    addReviewedSource(request: ReviewedSourceRequest): Promise<Source>
    get(request: WorkIdRequest): Promise<Work>
    getDetails(request: WorkIdRequest): Promise<WorkDetails>
    update(request: UpdateWorkRequest): Promise<Work>
    updateDetailed(request: DetailedUpdateWorkRequest): Promise<WorkDetails>
    list(request?: ListWorksRequest): Promise<Work[]>
    trash(request: WorkIdRequest): Promise<Work>
    listTrash(): Promise<Work[]>
    restore(request: WorkIdRequest): Promise<Work>
    deletePermanently(request: WorkIdRequest): Promise<void>
    previewMerge(request: WorkMergePreviewRequest): Promise<WorkMergePreview>
    merge(request: WorkMergeExecuteRequest): Promise<WorkMergeResult>
  }
  progress: {
    get(request: WorkIdRequest): Promise<ProgressState>
    update(request: UpdateProgressRequest): Promise<ProgressUpdateResult>
    increment(request: NumericProgressActionRequest): Promise<ProgressUpdateResult>
    decrement(request: NumericProgressActionRequest): Promise<ProgressUpdateResult>
    undo(request: HistoryIdRequest): Promise<ProgressUpdateResult>
    history(request: WorkIdRequest): Promise<ReadingHistory[]>
  }
  sources: {
    create(request: CreateSourceRequest): Promise<Source>
    update(request: UpdateSourceRequest): Promise<Source>
    list(request: WorkIdRequest): Promise<Source[]>
    listLibrary(): Promise<LibrarySourceEntry[]>
    setPreferred(request: SourceIdRequest): Promise<Source>
    archive(request: SourceIdRequest): Promise<Source>
    markUnavailable(request: SourceIdRequest): Promise<Source>
    reactivate(request: SourceIdRequest): Promise<Source>
    markUsed(request: SourceIdRequest): Promise<Source>
    deletePermanently(request: SourceIdRequest): Promise<void>
    /** Página da obra em cada fonte: o destino de “Continuar lendo”. */
    seriesPages(request: SeriesPagesRequest): Promise<Record<string, SeriesPage>>
  }
  aliases: {
    list(request: WorkIdRequest): Promise<Alias[]>
    create(request: CreateAliasRequest): Promise<Alias>
    update(request: UpdateAliasRequest): Promise<Alias>
    delete(request: AliasIdRequest): Promise<void>
  }
  creators: {
    list(request: WorkIdRequest): Promise<Creator[]>
    create(request: CreateCreatorRequest): Promise<Creator>
    update(request: UpdateCreatorRequest): Promise<Creator>
    delete(request: CreatorIdRequest): Promise<void>
  }
  genres: {
    list(): Promise<Genre[]>
    create(request: CreateGenreRequest): Promise<Genre>
    addToWork(request: GenreWorkRequest): Promise<void>
    removeFromWork(request: GenreWorkRequest): Promise<void>
  }
  tags: {
    list(): Promise<Tag[]>
    create(request: CreateTagRequest): Promise<Tag>
    addToWork(request: TagWorkRequest): Promise<void>
    removeFromWork(request: TagWorkRequest): Promise<void>
  }
  collections: {
    list(): Promise<Collection[]>
    create(request: CreateCollectionRequest): Promise<Collection>
    update(request: UpdateCollectionRequest): Promise<Collection>
    delete(request: CollectionIdRequest): Promise<void>
    addWork(request: CollectionWorkRequest): Promise<void>
    removeWork(request: CollectionWorkRequest): Promise<void>
    listForWork(request: WorkIdRequest): Promise<Collection[]>
  }
  assets: {
    selectCover(request: WorkIdRequest): Promise<Work | null>
    setRemoteCover(request: RemoteCoverRequest): Promise<Work>
    removeCover(request: WorkIdRequest): Promise<Work>
    readCover(request: WorkIdRequest): Promise<string | null>
  }
  shell: {
    openExternal(request: OpenExternalRequest): Promise<void>
  }
  chapters: ChaptersApi
  library: {
    search(request: SearchLibraryRequest): Promise<Work[]>
    query(request?: LibraryQuery): Promise<Work[]>
    summary(): Promise<LibrarySummary>
    home(request?: HomeRequest): Promise<HomeData>
    statistics(request: import('./reading-statistics').ReadingStatisticsRequest): Promise<import('./reading-statistics').ReadingStatistics>
    /** `null` quando o ano ainda não abriu ou tem pouca leitura. */
    retrospective(request: import('./retrospective').RetrospectiveRequest): Promise<import('./retrospective').ReadingRetrospective | null>
    /** Anos com retrospectiva disponível, do mais recente ao mais antigo. */
    retrospectiveYears(): Promise<number[]>
    /** Devolve `null` quando a pessoa cancela a escolha do arquivo. */
    saveRetrospectivePoster(request: import('./retrospective').RetrospectivePosterRequest): Promise<{ path: string } | null>
  }
}
