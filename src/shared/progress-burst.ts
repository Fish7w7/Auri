import type { ReadingHistory } from './types/domain'

/** Intervalo máximo entre dois cliques em “+1” para contarem como a mesma alteração. */
export const INCREMENT_BURST_MS = 10_000

export function isWithinIncrementBurst(previous: string, next: string): boolean {
  const gap = Date.parse(next) - Date.parse(previous)
  return gap >= 0 && gap <= INCREMENT_BURST_MS
}

const isSingleStep = ({ eventType, oldChapter, newChapter, note }: ReadingHistory) =>
  eventType === 'progress_update' && !note && oldChapter?.number != null && newChapter?.number === oldChapter.number + 1

/**
 * Junta, só para exibir, os cliques seguidos salvos um a um por versões anteriores. Recebe do mais recente
 * ao mais antigo. O primeiro fica como está: é o único que pode ser desfeito, e desfazer vale só para ele.
 */
export function groupHistoryBursts(history: readonly ReadingHistory[]): ReadingHistory[] {
  const groups: ReadingHistory[] = []
  let oldest: ReadingHistory | null = null
  history.forEach((event, index) => {
    const joins = index > 1 && oldest !== null && isSingleStep(oldest) && isSingleStep(event) && event.sourceId === oldest.sourceId &&
      event.newChapter!.number === oldest.oldChapter!.number && isWithinIncrementBurst(event.occurredAt, oldest.occurredAt)
    if (joins) groups[groups.length - 1] = { ...groups[groups.length - 1], oldChapter: event.oldChapter }
    else groups.push(event)
    oldest = event
  })
  return groups
}
