import type { AppSettings } from '@shared/contracts'
import type { Logger } from '../../logging/logger'
import type { ChapterAlertStore } from './chapter-alert-store'
import type { ChapterTrackingService, NewChapterSummary } from './chapter-tracking-service'

const HOUR_MS = 3_600_000
export const AUTO_CHECK_INTERVALS: Record<AppSettings['chapterAutoCheckInterval'], number> = {
  '6h': 6 * HOUR_MS,
  '12h': 12 * HOUR_MS,
  '24h': 24 * HOUR_MS
}
/** Espera depois de abrir o app, para não disputar a inicialização. */
const START_DELAY_MS = 90_000
/** Frequência com que o agendador confere se já está na hora; a verificação em si segue o intervalo escolhido. */
const TICK_MS = 15 * 60_000

export interface ChapterAutoCheckOptions {
  isOnline(): boolean
  /** Chamado somente quando há obras com capítulos novos que antes não tinham. */
  notify(works: NewChapterSummary[]): void
  now?: () => number
  startDelayMs?: number
  tickMs?: number
}

/**
 * Verifica os capítulos em segundo plano no intervalo escolhido. Uma verificação manual de todas as
 * obras também conta, então o automático não repete uma consulta que a pessoa acabou de fazer.
 */
export class ChapterAutoCheckService {
  private readonly now: () => number
  private startTimer: ReturnType<typeof setTimeout> | null = null
  private tickTimer: ReturnType<typeof setInterval> | null = null
  private removeListeners: Array<() => void> = []
  private ticking: Promise<void> | null = null
  private disposed = false

  constructor(
    private readonly chapters: Pick<ChapterTrackingService, 'getState' | 'runCheck' | 'newChapterSummary' | 'onCheckEvent'>,
    private readonly settings: { getSettings(): AppSettings; onDidChange(listener: (settings: AppSettings) => void): () => void },
    private readonly alerts: ChapterAlertStore,
    private readonly logger: Logger,
    private readonly options: ChapterAutoCheckOptions
  ) {
    this.now = options.now ?? Date.now
  }

  start(): void {
    if (this.disposed || this.tickTimer) return
    this.startTimer = setTimeout(() => { this.startTimer = null; void this.tick() }, this.options.startDelayMs ?? START_DELAY_MS)
    this.tickTimer = setInterval(() => void this.tick(), this.options.tickMs ?? TICK_MS)
    this.removeListeners.push(
      this.chapters.onCheckEvent((event) => {
        // Verificação manual de todas as obras: conta como a rodada do período.
        if (event.kind === 'started' && event.state.workId === null) this.alerts.setLastAutomaticCheckAt(new Date(this.now()).toISOString())
      }),
      this.settings.onDidChange((settings) => {
        // Ligar a opção ou encurtar o intervalo pode deixar uma rodada já vencida.
        if (settings.chapterAutoCheck && !this.startTimer) void this.tick()
      })
    )
  }

  /** Confere se está na hora e, se estiver, verifica todas as obras. Seguro de chamar a qualquer momento. */
  tick(): Promise<void> {
    this.ticking ??= this.runIfDue().finally(() => { this.ticking = null })
    return this.ticking
  }

  isDue(): boolean {
    const settings = this.settings.getSettings()
    if (!settings.chapterAutoCheck) return false
    const last = this.alerts.lastAutomaticCheckAt()
    return last === null || this.now() - Date.parse(last) >= AUTO_CHECK_INTERVALS[settings.chapterAutoCheckInterval]
  }

  dispose(): void {
    this.disposed = true
    if (this.startTimer) clearTimeout(this.startTimer)
    if (this.tickTimer) clearInterval(this.tickTimer)
    this.startTimer = this.tickTimer = null
    for (const remove of this.removeListeners) remove()
    this.removeListeners = []
  }

  private async runIfDue(): Promise<void> {
    if (this.disposed || this.chapters.getState().running || !this.isDue()) return
    // Sem rede, tenta na próxima conferência sem gastar a rodada do período.
    if (!this.options.isOnline()) {
      this.logger.info('chapters', 'Verificação automática adiada: sem conexão.', { event: 'chapters.auto_check_offline' })
      return
    }
    const before = new Map(this.chapters.newChapterSummary().map((item) => [item.workId, item.newChapters]))
    this.alerts.setLastAutomaticCheckAt(new Date(this.now()).toISOString())
    this.logger.info('chapters', 'Verificação automática de capítulos iniciada.', { event: 'chapters.auto_check_started' })
    await this.chapters.runCheck()
    if (this.disposed) return
    const fresh = this.chapters.newChapterSummary().filter((item) => item.newChapters > (before.get(item.workId) ?? 0))
    this.logger.info('chapters', 'Verificação automática de capítulos concluída.', {
      event: 'chapters.auto_check_finished', worksWithNew: fresh.length
    })
    if (fresh.length && this.settings.getSettings().chapterNotifications) {
      try { this.options.notify(fresh) } catch (error) {
        this.logger.warn('chapters', 'Não foi possível exibir o aviso de capítulos novos.', {
          event: 'chapters.notify_failed', errorCode: error instanceof Error ? error.name : 'UNKNOWN'
        })
      }
    }
  }
}

/** Texto do aviso: até três obras pelo nome, o restante resumido. */
export function describeNewChapters(works: readonly NewChapterSummary[]): { title: string; body: string } {
  const total = works.length
  const title = total > 1 ? `${total} obras com capítulos novos` : works[0]?.newChapters === 1 ? 'Capítulo novo no Auri' : 'Capítulos novos no Auri'
  const named = works.slice(0, 3).map((work) => `${work.title} (+${work.newChapters})`)
  const rest = total - named.length
  const body = rest > 0 ? `${named.join(', ')} e mais ${rest} ${rest === 1 ? 'obra' : 'obras'}` : named.join(', ')
  return { title, body }
}
