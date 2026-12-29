import type Database from 'better-sqlite3'
import type { ChapterCheckFailure } from '@shared/chapter-tracking'
import type { EnrichmentProposal, EnrichmentState, EnrichmentSummary } from '@shared/enrichment'
import { portugueseGenre, portugueseGenres } from '@shared/genres'
import { enrichmentApplySchema } from '@shared/schemas/domain'
import type { Work } from '@shared/types/domain'
import { normalizeSearchText } from '@shared/utils/normalize-search-text'
import type { AliasRepository } from '../../database/repositories/alias-repository'
import type { CreatorRepository } from '../../database/repositories/creator-repository'
import type { GenreRepository } from '../../database/repositories/genre-repository'
import type { MetadataOverrideRepository } from '../../database/repositories/metadata-override-repository'
import type { WorkRepository } from '../../database/repositories/work-repository'
import type { Logger } from '../../logging/logger'
import { ChapterCheckError, createJsonRequest, type SeriesDetails } from '../chapter-tracking/chapter-site'
import type { ChapterTrackingService, SeriesSource } from '../chapter-tracking/chapter-tracking-service'
import { sanitizeExternalDescription } from '../metadata/providers/anilist/mapper'
import { generateId, parseDomainInput, utcNow, type Clock, type IdGenerator } from '../service-utils'
import type { PageTransport } from '../url-metadata/types'

const REQUEST_INTERVAL_MS = 300
const MAX_DESCRIPTION = 4_000
/** Repetir estes erros só insistiria com um site que já recusou ou está fora do ar. */
const STOP_REASONS = new Set<ChapterCheckFailure>(['offline', 'blocked', 'rate_limited'])
const MAX_CONSECUTIVE_FAILURES = 3
const IDLE: EnrichmentState = { phase: 'idle', total: 0, done: 0, proposals: [], failures: [], withoutData: 0 }

interface EnrichmentRepositories {
  works: WorkRepository
  genres: GenreRepository
  aliases: AliasRepository
  creators: CreatorRepository
  overrides: MetadataOverrideRepository
}

export interface WorkEnrichmentOptions {
  clock?: Clock
  idGenerator?: IdGenerator
  requestIntervalMs?: number
}

/**
 * Completa gêneros, sinopse e créditos com o que a própria fonte da obra publica. A identidade vem do
 * endereço cadastrado, não de uma busca por título, e só campos vazios e não editados são preenchidos.
 * Nada é gravado antes de a pessoa revisar.
 */
export class WorkEnrichmentService {
  private state: EnrichmentState = IDLE
  private run = 0
  private readonly clock: Clock
  private readonly idGenerator: IdGenerator
  private readonly requestIntervalMs: number

  constructor(
    private readonly db: Database.Database,
    private readonly repositories: EnrichmentRepositories,
    private readonly chapters: ChapterTrackingService,
    private readonly transport: PageTransport,
    private readonly logger: Logger,
    options: WorkEnrichmentOptions = {}
  ) {
    this.clock = options.clock ?? utcNow
    this.idGenerator = options.idGenerator ?? generateId
    this.requestIntervalMs = options.requestIntervalMs ?? REQUEST_INTERVAL_MS
  }

  summary(): EnrichmentSummary {
    const incomplete = this.incompleteWorks()
    return { incomplete: incomplete.length, supported: this.withSource(incomplete).length }
  }

  getState(): EnrichmentState { return structuredClone(this.state) }

  start(): EnrichmentState {
    if (this.state.phase !== 'running') void this.collect()
    return this.getState()
  }

  /** Encerra a busca e mantém para revisão o que já foi encontrado. */
  cancel(): EnrichmentState {
    this.run += 1
    if (this.state.phase === 'running') this.state = { ...this.state, phase: this.state.proposals.length ? 'ready' : 'idle' }
    return this.getState()
  }

  dispose(): void { this.run += 1 }

  async collect(): Promise<void> {
    const run = ++this.run
    const items = this.withSource(this.incompleteWorks())
    this.state = { ...IDLE, phase: 'running', total: items.length, proposals: [], failures: [] }
    const request = createJsonRequest(this.transport)
    let consecutive = 0
    let stop: ChapterCheckFailure | null = null
    for (const [index, { work, source }] of items.entries()) {
      if (index && !stop && this.requestIntervalMs) await new Promise((resolve) => setTimeout(resolve, this.requestIntervalMs))
      if (run !== this.run) return
      let failure: ChapterCheckFailure | null = stop
      if (!failure) {
        try {
          const details = await source.site.seriesDetails!(source.seriesUrl, request)
          if (run !== this.run) return
          consecutive = 0
          const proposal = this.propose(work, source, details)
          if (proposal) this.state.proposals.push(proposal)
          else this.state.withoutData += 1
        } catch (error) {
          if (run !== this.run) return
          failure = error instanceof ChapterCheckError ? error.reason : 'unreadable'
          consecutive = failure === 'login_required' || failure === 'restricted' || failure === 'not_found' ? 0 : consecutive + 1
          if (STOP_REASONS.has(failure) || consecutive >= MAX_CONSECUTIVE_FAILURES) stop = failure
        }
      }
      if (failure) this.state.failures.push({ workId: work.id, title: work.title, reason: failure })
      this.state.done += 1
    }
    this.state = { ...this.state, phase: 'ready' }
    this.logger.info('metadata', 'Busca de dados das fontes concluída.', {
      event: 'enrichment.collected', total: items.length, found: this.state.proposals.length, failed: this.state.failures.length
    })
  }

  apply(input: unknown): { updated: number } {
    const selected = new Set(parseDomainInput(enrichmentApplySchema, input).workIds)
    const proposals = this.state.proposals.filter((proposal) => selected.has(proposal.workId))
    const updated = this.db.transaction(() => {
      this.unifyGenres()
      return proposals.filter((proposal) => this.applyProposal(proposal)).length
    }).immediate()
    this.state = { ...this.state, proposals: this.state.proposals.filter((proposal) => !selected.has(proposal.workId)) }
    this.logger.info('metadata', 'Dados das fontes aplicados.', { event: 'enrichment.applied', updated })
    return { updated }
  }

  private incompleteWorks(): Work[] {
    return this.repositories.works.queryActive({}).filter((work) => {
      const missing = this.missing(work)
      return missing.genres || missing.description
    })
  }

  private withSource(works: readonly Work[]): Array<{ work: Work; source: SeriesSource }> {
    const sources = this.chapters.detailSources()
    return works.flatMap((work) => { const source = sources.get(work.id); return source ? [{ work, source }] : [] })
  }

  /** Um campo editado pela pessoa continua dela, mesmo que tenha ficado vazio de propósito. */
  private missing(work: Work) {
    const locked = new Set(this.repositories.overrides.listByWork(work.id).map((item) => item.fieldKey))
    return {
      genres: !locked.has('genres') && !this.repositories.genres.listByWork(work.id).length,
      description: !locked.has('description') && !work.description?.trim(),
      creators: !locked.has('creators') && !this.repositories.creators.listByWork(work.id).length,
      aliases: !locked.has('aliases'),
      publicationStatus: !locked.has('publication_status') && !work.publicationStatus,
      startDate: !locked.has('start_date') && !work.startDate
    }
  }

  private propose(work: Work, source: SeriesSource, details: SeriesDetails): EnrichmentProposal | null {
    const missing = this.missing(work)
    const genres = missing.genres ? portugueseGenres(details.genres) : []
    const description = missing.description ? sanitizeExternalDescription(details.description)?.slice(0, MAX_DESCRIPTION) ?? null : null
    if (!genres.length && !description) return null
    const alternative = details.alternativeTitle?.trim() || null
    const known = alternative && (normalizeSearchText(alternative) === work.normalizedTitle ||
      this.repositories.aliases.findByWorkAndNormalizedName(work.id, normalizeSearchText(alternative)))
    return {
      workId: work.id, title: work.title, sourceName: source.name, genres, description,
      alternativeTitle: missing.aliases && alternative && !known ? alternative : null,
      creators: missing.creators ? [...details.authors.map((name) => ({ name, role: 'author' as const })), ...details.artists.map((name) => ({ name, role: 'artist' as const }))] : [],
      publicationStatus: missing.publicationStatus ? details.publicationStatus : null,
      startDate: missing.startDate ? details.startYear : null
    }
  }

  /** A obra pode ter mudado entre a revisão e a gravação; confere de novo o que ainda está vazio. */
  private applyProposal(proposal: EnrichmentProposal): boolean {
    const work = this.repositories.works.findActiveById(proposal.workId)
    if (!work) return false
    const missing = this.missing(work)
    const now = this.clock()
    this.repositories.works.update({
      ...work,
      description: missing.description && proposal.description ? proposal.description : work.description,
      publicationStatus: missing.publicationStatus && proposal.publicationStatus ? proposal.publicationStatus : work.publicationStatus,
      startDate: missing.startDate && proposal.startDate ? proposal.startDate : work.startDate
    })
    if (missing.genres) for (const name of proposal.genres) this.repositories.genres.attachToWork(work.id, this.genreId(name))
    if (missing.creators) for (const creator of proposal.creators) {
      const normalizedName = normalizeSearchText(creator.name)
      if (normalizedName && !this.repositories.creators.findDuplicate(work.id, normalizedName, creator.role)) {
        this.repositories.creators.create({ id: this.idGenerator(), workId: work.id, name: creator.name, normalizedName, role: creator.role, source: 'source', createdAt: now })
      }
    }
    if (missing.aliases && proposal.alternativeTitle) {
      const normalizedName = normalizeSearchText(proposal.alternativeTitle)
      if (normalizedName && !this.repositories.aliases.findByWorkAndNormalizedName(work.id, normalizedName)) {
        this.repositories.aliases.create({ id: this.idGenerator(), workId: work.id, name: proposal.alternativeTitle, normalizedName, kind: 'alternative', source: 'source', createdAt: now })
      }
    }
    return true
  }

  private genreId(name: string): string {
    const normalizedName = normalizeSearchText(name)
    return (this.repositories.genres.findByNormalizedName(normalizedName) ?? this.repositories.genres.create({ id: this.idGenerator(), name, normalizedName })).id
  }

  /** Junta “Action”, vindo de importações antigas, com “Ação”, para o filtro não se dividir em dois. */
  private unifyGenres(): void {
    for (const genre of this.repositories.genres.listAll()) {
      const name = portugueseGenre(genre.name)
      if (normalizeSearchText(name) !== genre.normalizedName) this.repositories.genres.mergeInto(genre.id, this.genreId(name))
    }
  }
}
