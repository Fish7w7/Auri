import type { ReadingRetrospective, RetrospectiveWork } from '@shared/contracts'
import type { ProgressAdvance } from '../database/repositories/progress-advance-repository'
import { readSessions } from './reading-sessions'

const MINIMUM_CHAPTERS = 30
const MINIMUM_WORKS = 3

/** Devolve `null` quando o ano tem pouca leitura para contar uma história. */
export function buildRetrospective(year: number, advances: readonly ProgressAdvance[]): ReadingRetrospective | null {
  const { sessions, adjustments } = readSessions(advances)
  const works: RetrospectiveWork[] = []
  const positions = new Map<string, number>()
  const days = new Map<string, Set<string>>()
  for (const { workId, title, day, chapters } of sessions) {
    if (!positions.has(workId)) {
      positions.set(workId, works.push({ id: workId, title, chapters: 0, days: 0 }) - 1)
      days.set(workId, new Set())
    }
    const work = works[positions.get(workId)!]
    work.chapters += chapters
    work.days = days.get(workId)!.add(day).size
  }

  const chapters = works.reduce((total, work) => total + work.chapters, 0)
  if (chapters < MINIMUM_CHAPTERS || works.length < MINIMUM_WORKS) return null
  return {
    year, chapters, works, adjustments,
    sessions: sessions.map((session) => ({
      work: positions.get(session.workId)!, day: session.day, hour: session.start.getHours(),
      chapters: session.chapters, firstChapter: session.firstChapter
    })),
    coverWorks: [...new Map(advances.map(({ workId, title }) => [workId, { id: workId, title }])).values()]
  }
}
