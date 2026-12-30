import type { ProgressAdvance } from '../database/repositories/progress-advance-repository'

/** Avanços na mesma obra com menos que isso entre si são uma leitura só. */
const SESSION_GAP_MS = 2 * 60_000
/** Acima disso de uma vez, é a pessoa acertando o progresso, não lendo. */
const MAX_CHAPTERS_READ_AT_ONCE = 25
/** Uma maratona registrada capítulo a capítulo passa do limite, mas leva pelo menos isto por capítulo. */
const MARATHON_MS_PER_CHAPTER = 20_000

export interface ReadingSession {
  workId: string
  title: string
  start: Date
  /** Dia local, `AAAA-MM-DD`. */
  day: string
  chapters: number
  /** Primeiro capítulo lido; `null` quando os números não são inteiros. */
  firstChapter: number | null
}

export interface ReadingSessions {
  sessions: ReadingSession[]
  /** Saltos de progresso que ficaram fora da conta. */
  adjustments: { chapters: number; count: number }
}

export function localDay(date: Date): string {
  const part = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${part(date.getMonth() + 1)}-${part(date.getDate())}`
}

/**
 * Regra única do que conta como capítulo lido, usada por Estatísticas e pela retrospectiva.
 * Recebe os avanços do mais antigo ao mais recente.
 */
export function readSessions(advances: readonly ProgressAdvance[]): ReadingSessions {
  const bursts: Array<ProgressAdvance & { start: Date; end: number; amount: number }> = []
  const latest = new Map<string, (typeof bursts)[number]>()
  for (const advance of advances) {
    const start = new Date(advance.occurredAt)
    const previous = latest.get(advance.workId)
    if (previous && start.getTime() - previous.end < SESSION_GAP_MS) {
      previous.amount += advance.to - advance.from
      previous.to = advance.to
      previous.end = start.getTime()
      continue
    }
    const burst = { ...advance, start, end: start.getTime(), amount: advance.to - advance.from }
    latest.set(advance.workId, burst)
    bursts.push(burst)
  }

  const sessions: ReadingSession[] = []
  const adjustments = { chapters: 0, count: 0 }
  for (const { workId, title, start, end, from, to, amount } of bursts) {
    // Um capítulo extra, como 40 → 40.5, também é uma leitura.
    const chapters = Math.max(1, Math.round(amount))
    const tooFast = end - start.getTime() < (chapters - 1) * MARATHON_MS_PER_CHAPTER
    if (chapters > MAX_CHAPTERS_READ_AT_ONCE && tooFast) {
      adjustments.chapters += chapters
      adjustments.count += 1
      continue
    }
    const consecutive = Number.isInteger(from) && to - from === chapters
    sessions.push({ workId, title, start, day: localDay(start), chapters, firstChapter: consecutive ? from + 1 : null })
  }
  return { sessions, adjustments }
}
