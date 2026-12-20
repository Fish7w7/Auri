/**
 * Destino de “Continuar lendo”: a página principal da obra em cada fonte, nunca o último capítulo.
 * `pending` usa o formato de endereço conhecido do site enquanto a página não foi conferida.
 */
export type SeriesPageState = 'resolved' | 'pending' | 'unresolved'
export type SeriesPageEvidence = 'registered' | 'site_pattern' | 'json_ld'

export interface SeriesPage {
  sourceId: string
  url: string | null
  state: SeriesPageState
  evidence: SeriesPageEvidence | null
}

export interface SeriesPagesRequest {
  workId: string
  /** Confere agora as fontes ainda pendentes desta obra antes de responder. */
  resolve?: boolean
}
