import type { ReadingStatistics, ReadingStatisticsRequest } from '@shared/contracts'
import type { ProgressAdvance } from '../database/repositories/progress-advance-repository'
import { localDay, readSessions } from './reading-sessions'

const MAX_BUCKETS = 180
const RANKING_SIZE = 8

type GroupBy = ReadingStatisticsRequest['groupBy']

/** Primeiro dia do intervalo que contém `day`; a semana começa na segunda-feira. */
function calendarBucket(day: string, groupBy: GroupBy): string {
  const date = new Date(`${day}T00:00:00Z`)
  if (groupBy === 'month') date.setUTCDate(1)
  if (groupBy === 'week') date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7)
  return date.toISOString().slice(0, 10)
}

function previousBucket(key: string, groupBy: GroupBy): string {
  const date = new Date(`${key}T00:00:00Z`)
  if (groupBy === 'month') date.setUTCMonth(date.getUTCMonth() - 1)
  else date.setUTCDate(date.getUTCDate() - (groupBy === 'week' ? 7 : 1))
  return date.toISOString().slice(0, 10)
}

export function statisticsStart(period: ReadingStatisticsRequest['period'], now: Date): Date | null {
  return period === 'all' ? null : new Date(now.getFullYear(), now.getMonth(), now.getDate() - period + 1)
}

export function summarizeReading(advances: readonly ProgressAdvance[], groupBy: GroupBy, start: Date | null, now: Date): Omit<ReadingStatistics, 'library'> {
  const { sessions, adjustments } = readSessions(advances)
  const works = new Map<string, { workId: string; title: string; chapters: number; days: Set<string> }>()
  const buckets = new Map<string, { chapters: number; works: Set<string> }>()
  const days = new Set<string>()
  let chapters = 0
  for (const session of sessions) {
    const work = works.get(session.workId) ?? { workId: session.workId, title: session.title, chapters: 0, days: new Set<string>() }
    work.chapters += session.chapters
    work.days.add(session.day)
    works.set(session.workId, work)
    const key = calendarBucket(session.day, groupBy)
    const bucket = buckets.get(key) ?? { chapters: 0, works: new Set<string>() }
    bucket.chapters += session.chapters
    bucket.works.add(session.workId)
    buckets.set(key, bucket)
    days.add(session.day)
    chapters += session.chapters
  }

  const timeline: ReadingStatistics['timeline'] = []
  let timelineTruncated = false
  if (sessions.length) {
    const first = calendarBucket(start ? localDay(start) : sessions[0].day, groupBy)
    const last = calendarBucket(start ? localDay(now) : sessions[sessions.length - 1].day, groupBy)
    for (let key = last; key >= first && timeline.length < MAX_BUCKETS; key = previousBucket(key, groupBy)) {
      const bucket = buckets.get(key)
      timeline.push({ start: key, chapters: bucket?.chapters ?? 0, works: bucket?.works.size ?? 0 })
    }
    timeline.reverse()
    timelineTruncated = calendarBucket(sessions[0].day, groupBy) < timeline[0].start
  }

  return {
    activity: { chapters, works: works.size, days: days.size },
    adjustments, timeline, timelineTruncated,
    ranking: [...works.values()]
      .sort((left, right) => right.chapters - left.chapters || right.days.size - left.days.size || left.title.localeCompare(right.title, 'pt-BR'))
      .slice(0, RANKING_SIZE)
      .map((work) => ({ ...work, days: work.days.size }))
  }
}
