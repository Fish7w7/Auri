import type { ChapterCheckFailure } from './chapter-tracking'
import type { PublicationStatus } from './types/domain'

/** O que falta numa obra e a fonte dela informa. Campos já preenchidos nunca entram aqui. */
export interface EnrichmentProposal {
  workId: string
  title: string
  sourceName: string
  genres: string[]
  description: string | null
  alternativeTitle: string | null
  creators: Array<{ name: string; role: 'author' | 'artist' }>
  publicationStatus: PublicationStatus | null
  startDate: string | null
}

export interface EnrichmentState {
  phase: 'idle' | 'running' | 'ready'
  total: number
  done: number
  proposals: EnrichmentProposal[]
  /** Obras que a fonte não informou desta vez. */
  failures: Array<{ workId: string; title: string; reason: ChapterCheckFailure }>
  /** Obras consultadas cuja fonte também não tem os dados que faltam. */
  withoutData: number
}

export interface EnrichmentSummary {
  /** Obras sem gêneros ou sem sinopse. */
  incomplete: number
  /** Destas, as que têm uma fonte que o Auri consegue consultar. */
  supported: number
}

export interface EnrichmentApi {
  enrichment: {
    summary(): Promise<EnrichmentSummary>
    start(): Promise<EnrichmentState>
    state(): Promise<EnrichmentState>
    cancel(): Promise<EnrichmentState>
    apply(request: { workIds: string[] }): Promise<{ updated: number }>
  }
}
