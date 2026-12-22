import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import type { Logger } from '../../logging/logger'

/**
 * Estado leve dos avisos de capítulos: o maior capítulo de cada fonte que a pessoa já viu e a data
 * da última verificação automática. Fica fora do banco para não exigir migração; perder o arquivo
 * só faz os selos “novo” recomeçarem do zero.
 */
export interface ChapterAlertState {
  lastAutomaticCheckAt: string | null
  /** Maior capítulo numerado conhecido quando a pessoa abriu a obra, por fonte. */
  seen: Record<string, number>
}

export interface ChapterAlertStore {
  seen(sourceId: string): number | undefined
  markSeen(sourceId: string, chapter: number): void
  lastAutomaticCheckAt(): string | null
  setLastAutomaticCheckAt(at: string): void
}

export class MemoryChapterAlertStore implements ChapterAlertStore {
  constructor(protected state: ChapterAlertState = { lastAutomaticCheckAt: null, seen: {} }) {}
  seen(sourceId: string): number | undefined { return Object.hasOwn(this.state.seen, sourceId) ? this.state.seen[sourceId] : undefined }
  markSeen(sourceId: string, chapter: number): void {
    if (this.state.seen[sourceId] === chapter) return
    this.state = { ...this.state, seen: { ...this.state.seen, [sourceId]: chapter } }
    this.persist()
  }
  lastAutomaticCheckAt(): string | null { return this.state.lastAutomaticCheckAt }
  setLastAutomaticCheckAt(at: string): void {
    this.state = { ...this.state, lastAutomaticCheckAt: at }
    this.persist()
  }
  protected persist(): void { /* somente em memória */ }
}

export class FileChapterAlertStore extends MemoryChapterAlertStore {
  constructor(private readonly path: string, private readonly logger: Logger) {
    super(readState(path, logger))
  }

  protected override persist(): void {
    const temporary = `${this.path}.next`
    try {
      writeFileSync(temporary, `${JSON.stringify({ version: 1, ...this.state })}\n`, 'utf8')
      renameSync(temporary, this.path)
    } catch (error) {
      try { rmSync(temporary, { force: true }) } catch { /* preserva o erro original */ }
      // Um aviso perdido não justifica interromper a verificação.
      this.logger.warn('chapters', 'Não foi possível salvar o estado dos avisos de capítulos.', {
        event: 'chapters.alerts_write_failed', errorCode: error instanceof Error ? error.name : 'UNKNOWN'
      })
    }
  }
}

function readState(path: string, logger: Logger): ChapterAlertState {
  const empty: ChapterAlertState = { lastAutomaticCheckAt: null, seen: {} }
  if (!existsSync(path)) return empty
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as Partial<ChapterAlertState>
    const seen: Record<string, number> = {}
    if (raw.seen && typeof raw.seen === 'object') {
      for (const [sourceId, chapter] of Object.entries(raw.seen)) if (typeof chapter === 'number' && Number.isFinite(chapter)) seen[sourceId] = chapter
    }
    const last = typeof raw.lastAutomaticCheckAt === 'string' && !Number.isNaN(Date.parse(raw.lastAutomaticCheckAt)) ? raw.lastAutomaticCheckAt : null
    return { lastAutomaticCheckAt: last, seen }
  } catch {
    logger.warn('chapters', 'Estado dos avisos de capítulos inválido; recomeçando.', { event: 'chapters.alerts_invalid' })
    return empty
  }
}
