import type { Source } from '@shared/contracts'
import type { SeriesPage } from '@shared/series-page'
export { listEligibleReadingSources, readingSourceUrl, selectResumeSource } from '@shared/reading-sources'

function timestamp(value: string | null): number {
  if (!value) return 0
  const parsed = Date.parse(value)
  return Number.isNaN(parsed) ? 0 : parsed
}

function deterministicOrder(a: Source, b: Source): number {
  return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)
}

export function selectDefaultProgressSource(sources: Source[]): Source | null {
  const active = sources.filter((source) => source.status === 'active')
  const used = active.filter((source) => timestamp(source.lastUsedAt) > 0)
    .sort((a, b) => timestamp(b.lastUsedAt) - timestamp(a.lastUsedAt) || deterministicOrder(a, b))[0]
  return used ?? active.find((source) => source.isPreferred) ?? null
}

/** A fonte não tem uma página da obra confiável; o capítulo salvo não é aberto no lugar dela. */
export class SeriesPageUnavailableError extends Error {
  constructor(readonly source: Source) {
    super('Não foi possível identificar a página da obra nesta fonte.')
    this.name = 'SeriesPageUnavailableError'
  }
}

/**
 * “Continuar lendo” e “Ler”: abre a página da obra na fonte escolhida, onde fica a lista de
 * capítulos. Só “Ler do N” abre um capítulo específico.
 */
export async function openReadingSource(source: Source, operations: {
  seriesPage(source: Source): Promise<SeriesPage | undefined>
  openExternal(url: string): Promise<void>
  markUsed(sourceId: string): Promise<Source>
}): Promise<Source> {
  const page = await operations.seriesPage(source)
  if (!page?.url) throw new SeriesPageUnavailableError(source)
  await operations.openExternal(page.url)
  return operations.markUsed(source.id)
}

/** Pede ao app a página da obra, conferindo agora uma fonte ainda pendente. */
export async function fetchSeriesPage(source: Source): Promise<SeriesPage | undefined> {
  const pages = await window.auri.sources.seriesPages({ workId: source.workId, resolve: true })
  return pages[source.id]
}
