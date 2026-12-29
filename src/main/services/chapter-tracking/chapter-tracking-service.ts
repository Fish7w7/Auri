import type { ChapterCheckFailure, ChapterCheckState, ChapterOverview, ChapterTracking, PublishedChapter } from '@shared/chapter-tracking'
import { countNewChapters, countPendingChapters, hasAccumulatedChapters, hasPendingChapters, latestChapterNumber, pendingChapterCount } from '@shared/chapter-tracking'
import { listEligibleReadingSources, readingSourceUrl } from '@shared/reading-sources'
import type { Source, UserStatus, Work } from '@shared/types/domain'
import type { ChapterCheck, ChapterCheckRepository } from '../../database/repositories/chapter-check-repository'
import type { SourceRepository } from '../../database/repositories/source-repository'
import type { WorkRepository } from '../../database/repositories/work-repository'
import type { Logger } from '../../logging/logger'
import { chapterAcknowledgeRequestSchema, chapterCheckRequestSchema } from '@shared/schemas/domain'
import { DomainError } from '@shared/errors/domain-error'
import { normalizeChapter } from '@shared/utils/normalize-chapter'
import { MemoryChapterAlertStore, type ChapterAlertStore } from './chapter-alert-store'
import { parseDomainInput, utcNow, type Clock } from '../service-utils'
import type { PageTransport } from '../url-metadata/types'
import { ChapterCheckError, createJsonRequest, type ChapterSite } from './chapter-site'
import { lycanToons } from './lycantoons'
import { toonLivre } from './toonlivre'

/** Obras finalizadas ou abandonadas não acumulam leitura pendente. */
const TRACKED_STATUSES: UserStatus[] = ['reading', 'waiting', 'paused', 'want_to_read']
const SITE_CONCURRENCY = 2
const REQUEST_INTERVAL_MS = 300
/** Falhas que valem para o site inteiro: insistir só repetiria o erro ou agravaria o limite. */
const SITE_WIDE_FAILURES = new Set<ChapterCheckFailure>(['offline', 'blocked', 'rate_limited'])
const TRANSIENT_FAILURES = new Set<ChapterCheckFailure>(['timeout', 'site_error'])
const MAX_CONSECUTIVE_TRANSIENT_FAILURES = 3

interface TrackedSource { source: Source; site: ChapterSite; seriesUrl: string }
interface CheckItem extends TrackedSource { work: Work }

/** Página da obra numa fonte que também publica gêneros e sinopse. */
export interface SeriesSource { site: ChapterSite; seriesUrl: string; name: string }

export interface ChapterTrackingOptions {
  sites?: readonly ChapterSite[]
  clock?: Clock
  requestIntervalMs?: number
  alerts?: ChapterAlertStore
}

export type ChapterCheckEvent = { kind: 'started' | 'finished'; state: ChapterCheckState }

/** Lista de capítulos vista na página da obra, enviada pela extensão quando a pessoa pede. */
export interface PageChapterReport { workId: string; pageUrl: string; chapters: readonly string[] }
export interface PageChapterReportResult { sourceId: string; availableChapters: number; pendingChapters: number | null }

/** Obra com capítulos novos, para o aviso do sistema. */
export interface NewChapterSummary { workId: string; title: string; newChapters: number }

export class ChapterTrackingService {
  private readonly sites: readonly ChapterSite[]
  private readonly clock: Clock
  private readonly requestIntervalMs: number
  private readonly alerts: ChapterAlertStore
  private readonly listeners = new Set<(event: ChapterCheckEvent) => void>()
  private state: ChapterCheckState = { running: false, workId: null, total: 0, done: 0, finishedAt: null }
  private disposed = false

  constructor(
    private readonly works: WorkRepository,
    private readonly sources: SourceRepository,
    private readonly checks: ChapterCheckRepository,
    private readonly transport: PageTransport,
    private readonly logger: Logger,
    options: ChapterTrackingOptions = {}
  ) {
    this.sites = options.sites ?? [toonLivre, lycanToons]
    this.clock = options.clock ?? utcNow
    this.requestIntervalMs = options.requestIntervalMs ?? REQUEST_INTERVAL_MS
    this.alerts = options.alerts ?? new MemoryChapterAlertStore()
  }

  /** Início e fim de qualquer verificação, manual ou automática. */
  onCheckEvent(listener: (event: ChapterCheckEvent) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Situação local de cada obra, sem rede; obras sem fonte reconhecida ficam de fora. */
  track(works: readonly Work[]): Map<string, ChapterTracking> {
    const sourcesByWork = this.groupSources()
    const checks = new Map(this.checks.listAll().map((check) => [check.sourceId, check]))
    const result = new Map<string, ChapterTracking>()
    for (const work of works) {
      if (!TRACKED_STATUSES.includes(work.userStatus)) continue
      const tracking = this.describe(work, sourcesByWork.get(work.id) ?? [], checks)
      if (tracking) result.set(work.id, tracking)
    }
    return result
  }

  /** Todas as obras acompanhadas: não estão na Lixeira nem finalizadas ou abandonadas, mesmo que ocultas da Home. */
  overview(): ChapterOverview {
    const works = this.trackedWorks()
    const tracking = this.track(works)
    const overview: ChapterOverview = {
      tracking: Object.fromEntries(tracking), accumulated: 0, checkedAt: null, failures: [], notPermitted: [], unchecked: 0,
      withNew: 0, automaticCheckAt: this.alerts.lastAutomaticCheckAt()
    }
    for (const work of works) {
      const item = tracking.get(work.id)
      if (!item) continue
      if (hasAccumulatedChapters(item)) overview.accumulated += 1
      if (item.newChapters > 0) overview.withNew += 1
      if (item.checkedAt && (!overview.checkedAt || item.checkedAt > overview.checkedAt)) overview.checkedAt = item.checkedAt
      if (item.support === 'not_permitted') overview.notPermitted.push({ workId: work.id, title: work.title, sourceName: item.sourceName })
      else if (item.support === 'verifiable' && item.failure) {
        overview.failures.push({ workId: work.id, title: work.title, sourceName: item.sourceName, reason: item.failure.reason, hasPrevious: item.checkedAt !== null })
      } else if (item.support === 'verifiable' && !item.checkedAt) overview.unchecked += 1
    }
    return overview
  }

  /** Obras com capítulos novos agora, da que tem mais para a que tem menos. */
  newChapterSummary(): NewChapterSummary[] {
    const works = this.trackedWorks()
    const tracking = this.track(works)
    return works.flatMap((work) => {
      const newChapters = tracking.get(work.id)?.newChapters ?? 0
      return newChapters > 0 ? [{ workId: work.id, title: work.title, newChapters }] : []
    }).sort((left, right) => right.newChapters - left.newChapters)
  }

  /** A pessoa abriu a obra: os capítulos conhecidos deixam de ser novos. Sem rede. */
  acknowledge(input: unknown): void {
    const { workId } = parseDomainInput(chapterAcknowledgeRequestSchema, input)
    const tracked = this.selectSource(this.sources.listByWork(workId))
    if (!tracked?.site.listChapters) return
    const check = this.checks.listAll().find((item) => item.sourceId === tracked.source.id)
    if (!check?.chapters || check.seriesUrl !== tracked.seriesUrl) return
    const latest = latestChapterNumber(check.chapters)
    if (latest !== null) this.alerts.markSeen(tracked.source.id, latest)
  }

  /**
   * Salva a lista que a pessoa viu na página da obra como uma verificação bem-sucedida da fonte. Vale só
   * para a fonte que o Auri acompanha nessa obra e para sites que aceitam essa atualização; os endereços
   * dos capítulos são montados aqui, a partir da fonte, e não vêm da página.
   */
  reportFromPage(report: PageChapterReport): PageChapterReportResult {
    const work = this.works.findActiveById(report.workId)
    if (!work) throw new DomainError('WORK_NOT_FOUND', 'Obra não encontrada.')
    const pageUrl = URL.canParse(report.pageUrl) ? new URL(report.pageUrl) : null
    const site = pageUrl && this.sites.find((candidate) => candidate.hosts.includes(pageUrl.hostname))
    if (!pageUrl || !site?.chapterFromPage) throw new DomainError('INVALID_INPUT', 'Este site não aceita atualizar capítulos pela extensão.')
    const tracked = this.selectSource(this.sources.listByWork(work.id))
    if (!tracked || tracked.site !== site || tracked.seriesUrl !== site.seriesUrl(pageUrl)) {
      throw new DomainError('SOURCE_NOT_FOUND', 'Esta página não é a fonte acompanhada desta obra.')
    }
    const chapters = new Map<string, PublishedChapter>()
    for (const label of report.chapters) {
      const chapter = site.chapterFromPage(tracked.seriesUrl, label)
      if (chapter) chapters.set(chapter.number === null ? `label:${chapter.label}` : `number:${chapter.number}`, chapter)
    }
    if (!chapters.size) throw new DomainError('INVALID_INPUT', 'A página não trouxe capítulos reconhecíveis.')
    const list = [...chapters.values()]
    this.rememberBaseline(tracked.source.id, tracked.seriesUrl, list)
    this.checks.saveSuccess(tracked.source.id, tracked.seriesUrl, list, this.clock())
    this.logger.info('chapters', 'Lista de capítulos recebida pela extensão.', { event: 'chapters.page_report', site: site.name, total: list.length })
    this.emit('finished')
    return {
      sourceId: tracked.source.id,
      availableChapters: list.length,
      pendingChapters: pendingChapterCount(this.track([work]).get(work.id))
    }
  }

  /**
   * Capítulo logo depois do que a pessoa está lendo, na mesma obra e no mesmo site da página. Usa só a
   * lista salva: sem lista, em outra fonte ou no último capítulo conhecido, devolve `null`.
   */
  nextPublished({ workId, pageUrl, chapter }: { workId: string; pageUrl: string; chapter: string }): PublishedChapter | null {
    const tracked = this.selectSource(this.sources.listByWork(workId))
    const current = normalizeChapter(chapter).numericValue
    if (!tracked || current === null || !URL.canParse(pageUrl)) return null
    const page = new URL(pageUrl)
    if (!tracked.site.hosts.includes(page.hostname) || tracked.site.seriesUrl(page) !== tracked.seriesUrl) return null
    const check = this.checks.listAll().find((item) => item.sourceId === tracked.source.id)
    if (!check?.chapters || check.seriesUrl !== tracked.seriesUrl) return null
    return check.chapters.reduce<PublishedChapter | null>((next, candidate) =>
      candidate.number !== null && candidate.number > current && (next?.number == null || candidate.number < next.number) ? candidate : next, null)
  }

  /** Por obra, a fonte de onde dá para ler gêneros e sinopse. A preferida vem primeiro. */
  detailSources(): Map<string, SeriesSource> {
    const result = new Map<string, SeriesSource>()
    for (const [workId, sources] of this.groupSources()) {
      const tracked = [...sources].sort((left, right) => Number(right.isPreferred) - Number(left.isPreferred))
        .map((source) => this.resolve(source)).find((item) => item?.site.seriesDetails)
      if (tracked) result.set(workId, { site: tracked.site, seriesUrl: tracked.seriesUrl, name: sourceName(tracked.source, tracked.site) })
    }
    return result
  }

  /** Filtra e ordena uma lista já consultada usando os resultados salvos, sem acessar os sites. */
  selectWorks(works: readonly Work[], options: { minimum?: number; sortByPending?: boolean }): Work[] {
    const tracking = this.track(works)
    const selected = options.minimum ? works.filter((work) => hasPendingChapters(tracking.get(work.id), options.minimum!)) : [...works]
    if (!options.sortByPending) return selected
    // Contagens desconhecidas ficam depois das confirmadas, inclusive das obras em dia.
    const rank = (work: Work) => pendingChapterCount(tracking.get(work.id)) ?? -1
    return selected.map((work, index) => ({ work, index, rank: rank(work) }))
      .sort((left, right) => right.rank - left.rank || left.index - right.index)
      .map(({ work }) => work)
  }

  getState(): ChapterCheckState {
    return structuredClone(this.state)
  }

  startCheck(input: unknown = {}): ChapterCheckState {
    const { workId } = parseDomainInput(chapterCheckRequestSchema, input ?? {})
    if (!this.state.running && !this.disposed) void this.runCheck(workId)
    return this.getState()
  }

  async runCheck(workId?: string): Promise<void> {
    if (this.state.running || this.disposed) return
    const sourcesByWork = this.groupSources()
    const items: CheckItem[] = []
    for (const work of this.trackedWorks()) {
      if (workId && work.id !== workId) continue
      const tracked = this.selectSource(sourcesByWork.get(work.id) ?? [])
      if (tracked?.site.listChapters) items.push({ ...tracked, work })
    }
    this.state = { running: true, workId: workId ?? null, total: items.length, done: 0, finishedAt: null }
    this.emit('started')
    this.logger.info('chapters', 'Verificação de capítulos iniciada.', { event: 'chapters.check_started', total: items.length })
    try {
      await Promise.all([...groupBy(items, (item) => item.site)].map(([site, siteItems]) => this.checkSite(site, siteItems)))
    } catch (error) {
      this.logger.error('chapters', 'A verificação de capítulos foi interrompida.', {
        event: 'chapters.check_interrupted', errorCode: error instanceof Error ? error.name : 'UNKNOWN'
      })
    } finally {
      this.state = { ...this.state, running: false, finishedAt: this.clock() }
      this.logger.info('chapters', 'Verificação de capítulos concluída.', {
        event: 'chapters.check_finished', total: this.state.total
      })
      this.emit('finished')
    }
  }

  dispose(): void {
    this.disposed = true
    this.listeners.clear()
  }

  private emit(kind: ChapterCheckEvent['kind']): void {
    const event = { kind, state: this.getState() }
    for (const listener of this.listeners) {
      try { listener(event) } catch { /* um ouvinte com erro não interrompe a verificação */ }
    }
  }

  private async checkSite(site: ChapterSite, items: readonly CheckItem[]): Promise<void> {
    const sendRequest = createJsonRequest(this.transport)
    let nextSlot = 0
    const request = async (url: string) => {
      const now = Date.now()
      const wait = Math.max(0, nextSlot - now)
      nextSlot = now + wait + this.requestIntervalMs
      if (wait) await new Promise((resolve) => setTimeout(resolve, wait))
      return sendRequest(url)
    }

    let index = 0
    let stopReason: ChapterCheckFailure | null = null
    let transientFailures = 0
    const worker = async () => {
      while (index < items.length && !this.disposed) {
        const item = items[index++]
        const outcome: PublishedChapter[] | ChapterCheckFailure = stopReason ?? await this.listChapters(site, item, request)
        if (this.disposed) return
        if (typeof outcome === 'string') {
          transientFailures = TRANSIENT_FAILURES.has(outcome) ? transientFailures + 1 : 0
          if (SITE_WIDE_FAILURES.has(outcome) || transientFailures >= MAX_CONSECUTIVE_TRANSIENT_FAILURES) stopReason ??= outcome
        } else transientFailures = 0
        this.save(item, outcome)
      }
    }
    await Promise.all(Array.from({ length: SITE_CONCURRENCY }, worker))
  }

  private async listChapters(
    site: ChapterSite,
    item: CheckItem,
    request: (url: string) => Promise<unknown>
  ): Promise<PublishedChapter[] | ChapterCheckFailure> {
    try {
      return await site.listChapters!(item.seriesUrl, request)
    } catch (error) {
      const reason = error instanceof ChapterCheckError ? error.reason : 'unreadable'
      this.logger.warn('chapters', 'Não foi possível listar os capítulos de uma fonte.', {
        event: 'chapters.check_failed', site: site.name, reason
      })
      return reason
    }
  }

  private save(item: CheckItem, outcome: PublishedChapter[] | ChapterCheckFailure): void {
    const { source, seriesUrl } = item
    this.state.done += 1
    // A fonte pode ter sido editada ou excluída enquanto a consulta estava em andamento.
    const current = this.sources.findById(source.id)
    if (!current || this.resolve(current)?.seriesUrl !== seriesUrl) return
    if (typeof outcome !== 'string') {
      this.rememberBaseline(source.id, seriesUrl, outcome)
      this.checks.saveSuccess(source.id, seriesUrl, outcome, this.clock())
      return
    }
    this.checks.saveFailure(source.id, seriesUrl, outcome, this.clock())
  }

  /**
   * Primeira lista desta fonte com o recurso de avisos: o que já estava salvo conta como visto, então
   * só o que esta verificação trouxe de diferente vira novo. Sem lista anterior, nada é novo.
   */
  private rememberBaseline(sourceId: string, seriesUrl: string, chapters: readonly PublishedChapter[]): void {
    if (this.alerts.seen(sourceId) !== undefined) return
    const previous = this.checks.listAll().find((item) => item.sourceId === sourceId)
    const known = previous?.chapters && previous.seriesUrl === seriesUrl ? latestChapterNumber(previous.chapters) : null
    const baseline = known ?? latestChapterNumber(chapters)
    if (baseline !== null) this.alerts.markSeen(sourceId, baseline)
  }

  private describe(work: Work, sources: readonly Source[], checks: ReadonlyMap<string, ChapterCheck>): ChapterTracking | null {
    const tracked = this.selectSource(sources)
    const source = tracked?.source ?? activePreferred(sources)
    if (!source) return null
    const support = !tracked ? 'unsupported' : tracked.site.listChapters ? 'verifiable' : 'not_permitted'
    const alternative = support === 'verifiable' ? null : this.verifiableSources(sources)[0]
    if (support === 'unsupported' && !alternative) return null

    const stored = checks.get(source.id)
    const check = support === 'verifiable' && stored?.seriesUrl === tracked?.seriesUrl ? stored : undefined
    return {
      sourceId: source.id,
      sourceName: sourceName(source, tracked?.site),
      support,
      alternativeSourceName: alternative ? sourceName(alternative.source, alternative.site) : null,
      checkedAt: check?.checkedAt ?? null,
      pending: check?.chapters ? countPendingChapters(work.lastReadChapter, check.chapters) : null,
      failure: check?.failure ? { reason: check.failure, at: check.attemptedAt } : null,
      newChapters: check?.chapters ? countNewChapters(work.lastReadChapter, check.chapters, this.alerts.seen(source.id)) : 0
    }
  }

  /** A fonte preferida sempre decide; sem preferida, vale a fonte compatível usada por último. */
  private selectSource(sources: readonly Source[]): TrackedSource | null {
    const preferred = activePreferred(sources)
    if (preferred) return this.resolve(preferred)
    const verifiable = this.verifiableSources(sources)[0]
    if (verifiable) return verifiable
    for (const source of listEligibleReadingSources(sources)) {
      const tracked = this.resolve(source)
      if (tracked) return tracked
    }
    return null
  }

  private verifiableSources(sources: readonly Source[]): TrackedSource[] {
    return listEligibleReadingSources(sources).flatMap((source) => {
      const tracked = this.resolve(source)
      return tracked?.site.listChapters ? [tracked] : []
    })
  }

  private resolve(source: Source): TrackedSource | null {
    for (const value of [source.seriesUrl, source.lastReadUrl]) {
      if (!value || !URL.canParse(value)) continue
      const url = new URL(value)
      const site = this.sites.find((candidate) => candidate.hosts.includes(url.hostname))
      const seriesUrl = site?.seriesUrl(url)
      if (site && seriesUrl) return { source, site, seriesUrl }
    }
    return null
  }

  private trackedWorks(): Work[] {
    return this.works.queryActive({ userStatuses: TRACKED_STATUSES })
  }

  private groupSources(): Map<string, Source[]> {
    return groupBy(this.sources.listAll(), (source) => source.workId)
  }
}

function groupBy<K, T>(items: readonly T[], key: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>()
  for (const item of items) {
    const group = groups.get(key(item))
    if (group) group.push(item)
    else groups.set(key(item), [item])
  }
  return groups
}

function activePreferred(sources: readonly Source[]): Source | undefined {
  return sources.find((source) => source.isPreferred && source.status === 'active' && readingSourceUrl(source))
}

function sourceName(source: Source, site?: ChapterSite): string {
  return source.name || site?.name || source.domain
}
