import { DomainError } from '@shared/errors/domain-error'
import type { SeriesPage, SeriesPageEvidence } from '@shared/series-page'
import { seriesPagesRequestSchema } from '@shared/schemas/domain'
import type { Source } from '@shared/types/domain'
import { normalizeSourceUrl } from '@shared/utils/normalize-source-url'
import { weakChapterSeriesCandidate } from '@shared/utils/source-identity'
import { isSourceUrlAncestor } from '@shared/utils/source-url-ancestry'
import type { SeriesPageRepository, StoredSeriesPage } from '../../database/repositories/series-page-repository'
import type { SourceRepository } from '../../database/repositories/source-repository'
import type { Logger } from '../../logging/logger'
import type { ChapterSite } from '../chapter-tracking/chapter-site'
import { lycanToons } from '../chapter-tracking/lycantoons'
import { toonLivre } from '../chapter-tracking/toonlivre'
import { parseDomainInput, utcNow, type Clock } from '../service-utils'
import { extractSeriesEvidence } from '../url-metadata/page-metadata-extractor'
import type { FetchedPage } from '../url-metadata/types'

const REQUEST_INTERVAL_MS = 400
const DEFINITIVE_PAGE_ERRORS = new Set(['URL_NOT_FOUND', 'URL_UNSUPPORTED_CONTENT', 'URL_REDIRECT_BLOCKED', 'URL_DESTINATION_BLOCKED'])
const SCHEDULE_DELAY_MS = 600

export interface SeriesPageFetcher { fetch(url: string): Promise<FetchedPage> }

export interface SeriesPageServiceOptions {
  clock?: Clock
  sites?: readonly ChapterSite[]
  requestIntervalMs?: number
  scheduleDelayMs?: number
}

type Classification =
  | { kind: 'series'; url: string }
  | { kind: 'chapter'; candidate: string; site: ChapterSite | null }
  | { kind: 'unknown' }

/**
 * Decide o destino de “Continuar lendo” para cada fonte: a página da obra, não o capítulo.
 * O endereço cadastrado nunca é alterado; o resultado fica em `source_series_pages`, valendo
 * enquanto a fonte apontar para o mesmo endereço. Um endereço de capítulo é conferido uma vez
 * pela página do capítulo (JSON-LD `isPartOf`) quando o site permite.
 */
export class SeriesPageService {
  private readonly clock: Clock
  private readonly sites: readonly ChapterSite[]
  private readonly requestIntervalMs: number
  private readonly scheduleDelayMs: number
  /** Falhas de rede desta sessão: tenta de novo só na próxima abertura do app. */
  private readonly attempted = new Set<string>()
  private running: Promise<void> | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private lastRequestAt = 0
  private requests = 0
  private disposed = false

  constructor(
    private readonly sources: SourceRepository,
    private readonly pages: SeriesPageRepository,
    private readonly fetcher: SeriesPageFetcher,
    private readonly logger: Logger,
    options: SeriesPageServiceOptions = {}
  ) {
    this.clock = options.clock ?? utcNow
    this.sites = options.sites ?? [toonLivre, lycanToons]
    this.requestIntervalMs = options.requestIntervalMs ?? REQUEST_INTERVAL_MS
    this.scheduleDelayMs = options.scheduleDelayMs ?? SCHEDULE_DELAY_MS
  }

  /** Destino de cada fonte da obra. Com `resolve`, confere antes as fontes pendentes. */
  async listForWork(input: unknown): Promise<Record<string, SeriesPage>> {
    const { workId, resolve } = parseDomainInput(seriesPagesRequestSchema, input)
    const sources = this.sources.listByWork(workId)
    if (resolve) {
      for (const source of sources) {
        if (this.destination(source).state === 'pending') await this.resolveSource(source, true)
      }
    }
    return Object.fromEntries(sources.map((source) => [source.id, this.destination(source)]))
  }

  /** Sem rede: usa o resultado salvo ou o reconhecimento do endereço. */
  destination(source: Source): SeriesPage {
    const input = registeredUrl(source)
    const empty = { sourceId: source.id, url: null, evidence: null }
    if (!input) return { ...empty, state: 'unresolved' }
    const stored = this.pages.get(source.id)
    if (stored && stored.inputUrl === input) {
      return stored.state === 'resolved'
        ? { sourceId: source.id, url: stored.pageUrl, state: 'resolved', evidence: stored.evidence }
        : { ...empty, state: 'unresolved' }
    }
    const classification = this.classify(input)
    if (classification.kind === 'series') return { sourceId: source.id, url: classification.url, state: 'resolved', evidence: 'registered' }
    if (classification.kind === 'unknown') return { ...empty, state: 'unresolved' }
    // O formato de endereço do site já indica a obra; a página do capítulo ainda vai confirmar.
    return classification.site
      ? { sourceId: source.id, url: classification.candidate, state: 'pending', evidence: 'site_pattern' }
      : { ...empty, state: 'pending' }
  }

  /** Agenda uma passada por todas as fontes, agrupando mudanças próximas. */
  schedule(): void {
    if (this.disposed || this.timer) return
    this.timer = setTimeout(() => { this.timer = null; void this.resolveAll() }, this.scheduleDelayMs)
    this.timer.unref?.()
  }

  /** Idempotente: fontes já resolvidas para o mesmo endereço não são consultadas de novo. */
  resolveAll(): Promise<void> {
    if (this.running) return this.running
    this.running = (async () => {
      const startedAt = Date.now()
      let resolved = 0
      const requestsBefore = this.requests
      for (const source of this.sources.listAll()) {
        if (this.disposed) break
        const outcome = await this.resolveSource(source, false)
        if (outcome === 'saved') resolved += 1
      }
      if (resolved) this.logger.info('sources', 'Páginas das obras atualizadas.', { event: 'series_pages.resolved', resolved, requests: this.requests - requestsBefore, durationMs: Date.now() - startedAt })
    })().finally(() => { this.running = null })
    return this.running
  }

  dispose(): void {
    this.disposed = true
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }

  private async resolveSource(source: Source, retry: boolean): Promise<'saved' | 'skipped'> {
    const input = registeredUrl(source)
    if (!input) return 'skipped'
    const stored = this.pages.get(source.id)
    if (stored && stored.inputUrl === input) return 'skipped'
    const classification = this.classify(input)
    if (classification.kind === 'series') return this.save(source.id, input, classification.url, 'registered')
    if (classification.kind === 'unknown') return this.save(source.id, input, null, null)
    const { candidate, site } = classification
    if (site && !site.readsPages) return this.save(source.id, input, candidate, 'site_pattern')
    if (source.status === 'archived' || (!retry && this.attempted.has(source.id))) return 'skipped'

    let evidence: string[]
    try {
      evidence = await this.readEvidence(input)
    } catch (error) {
      // Resposta definitiva (página inexistente ou não HTML) vale como página sem evidência.
      if (error instanceof DomainError && DEFINITIVE_PAGE_ERRORS.has(error.code)) {
        return site ? this.save(source.id, input, candidate, 'site_pattern') : this.save(source.id, input, null, null)
      }
      this.attempted.add(source.id)
      this.logger.warn('sources', 'Página do capítulo indisponível; a obra será conferida depois.', { event: 'series_pages.fetch_failed', domain: source.domain })
      return 'skipped'
    }
    const confirmed = evidence.find((url) => site ? url === candidate : isSourceUrlAncestor(url, input) && url !== input)
    if (confirmed) return this.save(source.id, input, confirmed, 'json_ld')
    // Evidência que aponta para outra obra ou outro site impede o palpite.
    if (evidence.length) return this.save(source.id, input, null, null)
    return site ? this.save(source.id, input, candidate, 'site_pattern') : this.save(source.id, input, null, null)
  }

  private async readEvidence(url: string): Promise<string[]> {
    const wait = this.lastRequestAt + this.requestIntervalMs - Date.now()
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
    this.lastRequestAt = Date.now()
    this.requests += 1
    const page = await this.fetcher.fetch(url)
    const origin = new URL(url).origin
    return extractSeriesEvidence(page.html, page.finalUrl)
      .map((value) => normalizeSourceUrl(value))
      .filter((value): value is string => value !== null && new URL(value).origin === origin)
  }

  private save(sourceId: string, inputUrl: string, pageUrl: string | null, evidence: SeriesPageEvidence | null): 'saved' {
    const page: StoredSeriesPage = { sourceId, inputUrl, pageUrl, state: pageUrl ? 'resolved' : 'unresolved', evidence, resolvedAt: this.clock() }
    // A fonte pode ter sido removida durante a consulta.
    try { this.pages.save(page) } catch { return 'saved' }
    return 'saved'
  }

  private classify(input: string): Classification {
    const url = new URL(input)
    const site = this.sites.find((candidate) => candidate.hosts.includes(url.hostname))
    if (site) {
      const series = normalizeSourceUrl(site.seriesUrl(url))
      if (!series) return { kind: 'unknown' }
      return series === input ? { kind: 'series', url: series } : { kind: 'chapter', candidate: series, site }
    }
    const candidate = weakChapterSeriesCandidate(input)
    return candidate ? { kind: 'chapter', candidate, site: null } : { kind: 'series', url: input }
  }
}

/** Endereço que a pessoa cadastrou para a fonte; o último capítulo lido só vale quando não há outro. */
export function registeredUrl(source: Source): string | null {
  return normalizeSourceUrl(source.seriesUrl) ?? normalizeSourceUrl(source.lastReadUrl)
}
