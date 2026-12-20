import { describe, expect, it } from 'vitest'
import type { LibrarySourceEntry, Source } from '@shared/contracts'
import { readingSourceUrl } from '@shared/reading-sources'
import { groupLibrarySources, indexLibrarySources } from '../../src/renderer/src/lib/library-sources'
import { parseRoute } from '../../src/renderer/src/app/navigation'
import { finishWorkNavigation, registerWorkNavigation, armLibraryContextReturn, peekLibraryNavigationContext, resetNavigationSession } from '../../src/renderer/src/app/navigation-session'

function entry(id: string, fields: Partial<Source> = {}, workTitle = 'Crônicas do Auri'): LibrarySourceEntry {
  return { workTitle, source: {
    id, workId: 'work', name: null, domain: 'scan.test', language: null, seriesUrl: null,
    lastReadUrl: null, translatorGroup: null, status: 'active', isPreferred: false,
    lastUsedAt: null, createdAt: '2026-01-01', updatedAt: '2026-01-01', ...fields
  } }
}

describe('Central de Fontes', () => {
  it('groups distinct works and matches search across available fields', () => {
    const index = indexLibrarySources([
      entry('a', { seriesUrl: 'https://SCAN.test/manga/auri', isPreferred: true, lastUsedAt: '2026-05-08' }),
      entry('b', { seriesUrl: 'https://scan.test/another', translatorGroup: 'Equipe Ágata', lastUsedAt: 'invalid' }),
      entry('c', { seriesUrl: 'https://scan.test/third', workId: 'other' }, 'Outro título'),
      entry('d', { domain: 'desconhecido', seriesUrl: 'javascript:alert(1)' })
    ])
    expect(groupLibrarySources(index, '')).toMatchObject([
      { domain: 'scan.test', workCount: 2, preferredCount: 1, lastUsed: Date.parse('2026-05-08') },
      { domain: null, workCount: 1, preferredCount: 0, lastUsed: null }
    ])
    expect(groupLibrarySources(index, 'scan crônicas agata')[0].entries.map(({ source }) => source.id)).toEqual(['b'])
    expect(readingSourceUrl(index.find(({ source }) => source.id === 'd')!.source)).toBeNull()
  })

  it('flags equal addresses and likely chapter variants without flagging unrelated works on the domain', () => {
    const index = indexLibrarySources([
      entry('a', { seriesUrl: 'https://scan.test/obra/auri/' }),
      entry('b', { lastReadUrl: 'https://scan.test/obra/auri/capitulo-2' }),
      entry('c', { seriesUrl: 'https://scan.test/obra/auri#capa', workId: 'other' }),
      entry('d', { seriesUrl: 'https://scan.test/obra/other', lastReadUrl: 'https://scan.test/obra/other' })
    ])
    expect(index.filter(({ duplicate }) => duplicate).map(({ source }) => source.id)).toEqual(['a', 'b', 'c'])
  })

  it('restores the selected source domain after opening its work inside Biblioteca', () => {
    resetNavigationSession()
    const path = '/library/sources'
    expect(parseRoute(`#${path}`)).toEqual({ page: 'library', view: 'sources' })
    const sourceList = { domainsShown: 100, sourcesShown: 150, focusId: 'source-124' }
    registerWorkNavigation('work', 'library', { path, search: 'auri', sourceDomain: 'scan.test', query: {}, scrollTop: 4700, sourceList })
    sourceList.sourcesShown = 50
    const target = finishWorkNavigation('work')
    expect(target.path).toBe(path)
    armLibraryContextReturn(target.libraryContextId!)
    expect(peekLibraryNavigationContext(path)).toMatchObject({
      search: 'auri', sourceDomain: 'scan.test', scrollTop: 4700,
      sourceList: { domainsShown: 100, sourcesShown: 150, focusId: 'source-124' }
    })
    resetNavigationSession()
  })
})
