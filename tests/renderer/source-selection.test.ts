import { describe, expect, it, vi } from 'vitest'
import type { Source } from '@shared/contracts'
import {
  listEligibleReadingSources,
  openReadingSource,
  SeriesPageUnavailableError,
  selectResumeSource,
  readingSourceUrl,
  selectDefaultProgressSource
} from '@renderer/lib/source-selection'

function source(overrides: Partial<Source> = {}): Source {
  return {
    id: overrides.id ?? crypto.randomUUID(),
    workId: overrides.workId ?? '00000000-0000-4000-8000-000000000001',
    name: overrides.name ?? null,
    domain: overrides.domain ?? 'reader.example',
    language: overrides.language ?? null,
    seriesUrl: overrides.seriesUrl === undefined ? 'https://reader.example/work' : overrides.seriesUrl,
    lastReadUrl: overrides.lastReadUrl ?? null,
    translatorGroup: overrides.translatorGroup ?? null,
    status: overrides.status ?? 'active',
    isPreferred: overrides.isPreferred ?? false,
    lastUsedAt: overrides.lastUsedAt ?? null,
    createdAt: overrides.createdAt ?? '2026-08-01T00:00:00.000Z',
    updatedAt: overrides.updatedAt ?? '2026-08-01T00:00:00.000Z'
  }
}

describe('seleção e abertura de fontes', () => {
  it('prioriza último uso, depois preferência e mantém fallback determinístico', () => {
    const preferred = source({ id: 'preferred', isPreferred: true, createdAt: '2026-08-02T00:00:00.000Z' })
    const lastUsed = source({ id: 'used', lastUsedAt: '2026-08-20T00:00:00.000Z' })
    const archived = source({ id: 'archived', status: 'archived', lastUsedAt: '2026-08-21T00:00:00.000Z' })
    expect(listEligibleReadingSources([preferred, archived, lastUsed])[0]?.id).toBe('used')
    expect(listEligibleReadingSources([source({ id: 'later', createdAt: '2026-08-03T00:00:00.000Z' }), preferred])[0]?.id).toBe('preferred')
    expect(listEligibleReadingSources([source({ id: 'later', createdAt: '2026-08-03T00:00:00.000Z' }), source({ id: 'earlier' })]).map((item) => item.id)).toEqual(['earlier', 'later'])
  })

  it('não prioriza fonte indisponível no progresso manual', () => {
    const unavailable = source({ id: 'down', status: 'unavailable', lastUsedAt: '2026-08-22T00:00:00.000Z' })
    const preferred = source({ id: 'preferred', isPreferred: true })
    expect(selectDefaultProgressSource([unavailable, preferred])?.id).toBe('preferred')
    expect(selectDefaultProgressSource([unavailable])).toBeNull()
  })

  it('retoma o endereço persistido antes do endereço da série e ignora URLs inválidas', () => {
    const recent = source({ id: 'recent', lastUsedAt: '2026-08-21T00:00:00.000Z', isPreferred: true })
    const chapter = source({ id: 'chapter', lastReadUrl: 'https://example.org/chapter?id=7#pagina-2', lastUsedAt: '2026-08-20T00:00:00.000Z' })
    const invalid = source({ lastReadUrl: 'https://user:password@reader.example/work', seriesUrl: 'file:///a' })
    expect(selectResumeSource([recent, invalid, chapter])).toBe(chapter)
    expect(readingSourceUrl(chapter)).toBe(chapter.lastReadUrl)
    expect(selectResumeSource([invalid])).toBeNull()
    expect(readingSourceUrl({ ...recent, lastReadUrl: 'javascript:alert(1)' })).toBe(recent.seriesUrl)
    expect(selectResumeSource([{ ...chapter, status: 'unavailable' }, recent])).toBe(recent)
  })

  it('registra uso somente depois que a abertura é aceita e não altera preferência', async () => {
    const current = source({ id: 'source', isPreferred: false })
    const sequence: string[] = []
    const result = await openReadingSource(current, {
      seriesPage: async () => ({ sourceId: current.id, url: 'https://toonlivre.net/obra', state: 'resolved', evidence: 'json_ld' }),
      openExternal: async (url) => { sequence.push(`open ${url}`) },
      markUsed: async () => { sequence.push('mark'); return { ...current, lastUsedAt: '2026-08-28T12:00:00.000Z' } }
    })
    expect(sequence).toEqual(['open https://toonlivre.net/obra', 'mark'])
    expect(result).toMatchObject({ lastUsedAt: '2026-08-28T12:00:00.000Z', isPreferred: false })
  })

  it('não registra uso quando openExternal falha', async () => {
    const markUsed = vi.fn()
    await expect(openReadingSource(source(), {
      seriesPage: async () => ({ sourceId: 'x', url: 'https://toonlivre.net/obra', state: 'resolved', evidence: 'registered' }),
      openExternal: async () => { throw new Error('falha') },
      markUsed
    })).rejects.toThrow('falha')
    expect(markUsed).not.toHaveBeenCalled()
  })

  it('nunca abre o capítulo salvo quando a página da obra não foi identificada', async () => {
    const openExternal = vi.fn()
    const chapter = source({ seriesUrl: 'https://reader.example/obra/capitulo-134', lastReadUrl: 'https://reader.example/obra/capitulo-135' })
    await expect(openReadingSource(chapter, {
      seriesPage: async () => ({ sourceId: chapter.id, url: null, state: 'unresolved', evidence: null }),
      openExternal,
      markUsed: vi.fn()
    })).rejects.toBeInstanceOf(SeriesPageUnavailableError)
    expect(openExternal).not.toHaveBeenCalled()
  })
})
