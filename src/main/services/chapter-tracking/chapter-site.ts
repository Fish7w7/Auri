import type { ChapterCheckFailure, PublishedChapter } from '@shared/chapter-tracking'
import { DomainError } from '@shared/errors/domain-error'
import type { PublicationStatus } from '@shared/types/domain'
import type { PageTransport } from '../url-metadata/types'

export class ChapterCheckError extends Error {
  constructor(readonly reason: ChapterCheckFailure) {
    super(reason)
    this.name = 'ChapterCheckError'
  }
}

/** Dados públicos da obra na própria fonte. */
export interface SeriesDetails {
  genres: string[]
  description: string | null
  alternativeTitle: string | null
  authors: string[]
  artists: string[]
  publicationStatus: PublicationStatus | null
  startYear: string | null
}

export type JsonRequest = (url: string) => Promise<unknown>

export interface ChapterSite {
  name: string
  hosts: readonly string[]
  /** Converte qualquer endereço da obra ou de um capítulo no endereço canônico da obra. */
  seriesUrl(url: URL): string | null
  /** Permite ler a página de um capítulo para confirmar a obra. Falso quando o site não autoriza outros aplicativos. */
  readsPages: boolean
  /** Ausente quando o site não autoriza consultas por outros aplicativos. */
  listChapters?(seriesUrl: string, request: JsonRequest): Promise<PublishedChapter[]>
  /** Gêneros, sinopse e créditos publicados na página da obra. */
  seriesDetails?(seriesUrl: string, request: JsonRequest): Promise<SeriesDetails>
  /**
   * Converte um capítulo da lista que a pessoa viu na página da obra (enviada pela extensão).
   * Ausente quando o site não aceita essa atualização.
   */
  chapterFromPage?(seriesUrl: string, label: string): PublishedChapter | null
}

const REQUEST_LIMITS = { maxBytes: 4 * 1024 * 1024, timeoutMs: 15_000, accept: 'application/json' }

export function createJsonRequest(transport: PageTransport): JsonRequest {
  return async (url) => {
    let response
    try {
      response = await transport.request(url, REQUEST_LIMITS)
    } catch (error) {
      throw new ChapterCheckError(transportFailure(error))
    }
    const { statusCode, headers } = response
    const isJson = /^application\/(?:[\w.+-]+\+)?json\b/i.test(headers['content-type'] ?? '')
    if (headers['cf-mitigated']) throw new ChapterCheckError('blocked')
    if (statusCode === 401) throw new ChapterCheckError('login_required')
    if (statusCode === 403) throw new ChapterCheckError(!isJson ? 'blocked' : declaresLoginRequired(response.body) ? 'login_required' : declaresRestricted(response.body) ? 'restricted' : 'blocked')
    if (statusCode === 404 || statusCode === 410) throw new ChapterCheckError('not_found')
    if (statusCode === 429) throw new ChapterCheckError('rate_limited')
    if (statusCode >= 300 && statusCode < 400) throw new ChapterCheckError('blocked')
    if (statusCode < 200 || statusCode >= 300) throw new ChapterCheckError('site_error')
    if (!isJson) throw new ChapterCheckError('unreadable')
    try { return JSON.parse(response.body.toString('utf8')) as unknown }
    catch { throw new ChapterCheckError('unreadable') }
  }
}

/** “Exige login” só com evidência na resposta, como `requiresAuth` ou uma mensagem sobre conta. */
function declaresLoginRequired(body: Buffer): boolean {
  try {
    const value = JSON.parse(body.toString('utf8')) as Record<string, unknown>
    if (value.requiresAuth === true || value.requiresLogin === true || value.loginRequired === true) return true
    const message = [value.error, value.message].filter((text) => typeof text === 'string').join(' ')
    return /cadastrad|login|entrar na conta|sign[ -]?in|log[ -]?in|registered users/i.test(message)
  } catch {
    return false
  }
}

/**
 * Recusa que vale só para esta obra, como `requiresAdmin`. Sem separar do bloqueio do site, uma única
 * obra restrita interromperia a verificação de todas as seguintes.
 */
function declaresRestricted(body: Buffer): boolean {
  try {
    const value = JSON.parse(body.toString('utf8')) as Record<string, unknown>
    return value.requiresAdmin === true || value.adminOnly === true
  } catch {
    return false
  }
}

function transportFailure(error: unknown): ChapterCheckFailure {
  if (!(error instanceof DomainError)) return 'site_error'
  if (error.details?.offline === true) return 'offline'
  if (error.code === 'URL_FETCH_TIMEOUT') return 'timeout'
  return error.code === 'URL_RESPONSE_TOO_LARGE' ? 'unreadable' : 'site_error'
}
