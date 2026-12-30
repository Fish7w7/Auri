import type { z } from 'zod'
import type { retrospectivePosterSchema, retrospectiveRequestSchema } from '../schemas/retrospective'

export type RetrospectiveRequest = z.infer<typeof retrospectiveRequestSchema>
export type RetrospectivePosterRequest = z.infer<typeof retrospectivePosterSchema>

export interface RetrospectiveWork {
  id: string
  title: string
  chapters: number
  /** Dias diferentes em que a obra teve leitura. */
  days: number
}

/** Capítulos registrados de uma vez na mesma obra. */
export interface RetrospectiveSession {
  /** Posição em `works`. */
  work: number
  /** Dia local, `AAAA-MM-DD`. */
  day: string
  hour: number
  chapters: number
  /** Primeiro capítulo lido; `null` quando os números não são inteiros. */
  firstChapter: number | null
}

export interface ReadingRetrospective {
  year: number
  chapters: number
  /** Na ordem da primeira leitura do ano. */
  works: RetrospectiveWork[]
  sessions: RetrospectiveSession[]
  /** Saltos de progresso grandes demais para contar como leitura. */
  adjustments: { chapters: number; count: number }
  /** Obras com qualquer avanço no ano, inclusive só por acerto de progresso. */
  coverWorks: Array<Pick<RetrospectiveWork, 'id' | 'title'>>
}
