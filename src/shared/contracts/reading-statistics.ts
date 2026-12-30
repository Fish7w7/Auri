import type { z } from 'zod'
import type { readingStatisticsSchema } from '../schemas/reading-statistics'
import type { MediaType, UserStatus } from '../types/domain'

export type ReadingStatisticsRequest = z.infer<typeof readingStatisticsSchema>

export interface ReadingActivity {
  /** Capítulos lidos, sem acertos de progresso. */
  chapters: number
  /** Obras diferentes com leitura. */
  works: number
}

export interface ReadingStatistics {
  library: {
    total: number
    completed: number
    inProgress: number
    notStarted: number
    byStatus: Partial<Record<UserStatus, number>>
    byMediaType: Partial<Record<MediaType, number>>
  }
  activity: ReadingActivity & { days: number }
  /** Saltos de progresso grandes demais para contar como leitura. */
  adjustments: { chapters: number; count: number }
  timeline: Array<ReadingActivity & { start: string }>
  timelineTruncated: boolean
  /** Da obra com mais capítulos lidos à com menos. */
  ranking: Array<{ workId: string; title: string; chapters: number; days: number }>
}
