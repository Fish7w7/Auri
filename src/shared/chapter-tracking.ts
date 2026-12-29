import type { ChapterProgress } from './types/domain'

/** Quantidade de capítulos pendentes que destaca a obra e a inclui no filtro da Home. */
export const ACCUMULATED_CHAPTERS = 5

export interface PublishedChapter {
  label: string
  number: number | null
  url: string
}

export const CHAPTER_CHECK_FAILURES = [
  'offline', 'timeout', 'blocked', 'login_required', 'restricted', 'rate_limited',
  'not_found', 'site_error', 'unreadable', 'incomplete'
] as const
export type ChapterCheckFailure = (typeof CHAPTER_CHECK_FAILURES)[number]

export type PendingChapters =
  /** `atLeast` indica que a fonte também lista entradas sem número, que não entram na contagem. */
  | { kind: 'pending'; count: number; atLeast: boolean; next: { label: string; url: string } }
  | { kind: 'up_to_date'; unnumbered: number }
  | { kind: 'no_progress'; available: number }
  | { kind: 'unknown' }

export interface ChapterTracking {
  sourceId: string
  sourceName: string
  /** `not_permitted`: o site não autoriza consultas por outros aplicativos. `unsupported`: não há adaptador. */
  support: 'verifiable' | 'not_permitted' | 'unsupported'
  /** Outra fonte da mesma obra que poderia ser verificada se fosse a preferida. */
  alternativeSourceName: string | null
  /** Última verificação bem-sucedida; `pending` sempre se refere a ela. */
  checkedAt: string | null
  pending: PendingChapters | null
  /** Preenchido somente quando a tentativa mais recente falhou. */
  failure: { reason: ChapterCheckFailure; at: string } | null
  /** Capítulos pra ler que apareceram depois da última vez que a pessoa abriu a obra. */
  newChapters: number
}

export interface ChapterCheckState {
  running: boolean
  /** Obra verificada individualmente; `null` para a verificação de todas. */
  workId: string | null
  total: number
  done: number
  finishedAt: string | null
}

/** Situação salva de todas as obras acompanhadas. É a mesma regra da Home, da Biblioteca e dos detalhes. */
export interface ChapterOverview {
  tracking: Record<string, ChapterTracking>
  /** Obras distintas com pelo menos `ACCUMULATED_CHAPTERS` capítulos pra ler. */
  accumulated: number
  checkedAt: string | null
  /** Obras cuja tentativa mais recente falhou. `hasPrevious` indica um resultado anterior ainda exibido. */
  failures: Array<{ workId: string; title: string; sourceName: string; reason: ChapterCheckFailure; hasPrevious: boolean }>
  notPermitted: Array<{ workId: string; title: string; sourceName: string }>
  /** Obras com fonte compatível que ainda não tiveram uma verificação concluída. */
  unchecked: number
  /** Obras com capítulos novos desde a última vez que foram abertas. */
  withNew: number
  /** Última verificação automática iniciada; `null` se nunca houve. */
  automaticCheckAt: string | null
}

export interface ChaptersApi {
  overview(): Promise<ChapterOverview>
  /** Inicia a verificação em segundo plano ou devolve a que já está em andamento. */
  check(request?: { workId?: string }): Promise<ChapterCheckState>
  checkState(): Promise<ChapterCheckState>
  /** Marca como vistos os capítulos atuais da obra; o selo “novo” some. */
  acknowledge(request: { workId: string }): Promise<void>
}

export function countPendingChapters(
  progress: ChapterProgress | null,
  chapters: readonly PublishedChapter[]
): PendingChapters {
  const numbered = new Map<number, PublishedChapter>()
  const unnumbered = new Set<string>()
  for (const chapter of chapters) {
    if (chapter.number === null) unnumbered.add(chapter.label)
    else if (!numbered.has(chapter.number)) numbered.set(chapter.number, chapter)
  }
  if (!progress) return { kind: 'no_progress', available: numbered.size + unnumbered.size }
  if (progress.number === null) return { kind: 'unknown' }

  const current = progress.number
  const pending = [...numbered.keys()].filter((number) => number > current)
  if (!pending.length) return { kind: 'up_to_date', unnumbered: unnumbered.size }
  const next = numbered.get(pending.reduce((lowest, number) => Math.min(lowest, number)))!
  return {
    kind: 'pending',
    count: pending.length,
    atLeast: unnumbered.size > 0,
    next: { label: next.label, url: next.url }
  }
}

/** Maior capítulo numerado da lista, ou `null` se nenhum tiver número. */
export function latestChapterNumber(chapters: readonly PublishedChapter[]): number | null {
  let latest: number | null = null
  for (const chapter of chapters) if (chapter.number !== null && (latest === null || chapter.number > latest)) latest = chapter.number
  return latest
}

/**
 * Capítulos novos: publicados depois do último capítulo visto e ainda não lidos. Sem referência
 * de “visto”, nada é novo — a primeira verificação nunca marca a biblioteca inteira.
 */
export function countNewChapters(progress: ChapterProgress | null, chapters: readonly PublishedChapter[], seen: number | undefined): number {
  if (seen === undefined) return 0
  const floor = progress?.number != null ? Math.max(seen, progress.number) : seen
  const numbers = new Set<number>()
  for (const chapter of chapters) if (chapter.number !== null && chapter.number > floor) numbers.add(chapter.number)
  return numbers.size
}

/** Capítulos pra ler confirmados: 0 quando em dia, `null` quando a quantidade é desconhecida. */
export function pendingChapterCount(tracking: ChapterTracking | undefined): number | null {
  if (tracking?.pending?.kind === 'pending') return tracking.pending.count
  return tracking?.pending?.kind === 'up_to_date' ? 0 : null
}

export function hasPendingChapters(tracking: ChapterTracking | undefined, minimum: number): boolean {
  return (pendingChapterCount(tracking) ?? 0) >= minimum
}

export function hasAccumulatedChapters(tracking: ChapterTracking | undefined): boolean {
  return hasPendingChapters(tracking, ACCUMULATED_CHAPTERS)
}
