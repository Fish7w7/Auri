import type { LibrarySourceEntry } from '@shared/contracts'
import { normalizeSearchText } from '@shared/utils/normalize-search-text'
import { normalizeSourceUrl } from '@shared/utils/normalize-source-url'
import { weakChapterSeriesCandidate } from '@shared/utils/source-identity'

const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })

export interface IndexedLibrarySource extends LibrarySourceEntry {
  domain: string | null
  searchText: string
  lastUsed: number | null
  duplicate: boolean
}

export interface LibrarySourceGroup {
  domain: string | null
  entries: IndexedLibrarySource[]
  workCount: number
  preferredCount: number
  lastUsed: number | null
}

export function indexLibrarySources(entries: readonly LibrarySourceEntry[]): IndexedLibrarySource[] {
  const exact = new Map<string, Set<string>>()
  const related = new Map<string, Set<string>>()
  const index = entries.map((entry) => {
    const { source } = entry
    const series = normalizeSourceUrl(source.seriesUrl)
    const chapter = normalizeSourceUrl(source.lastReadUrl)
    const urls = [series, chapter].filter((url): url is string => url !== null)
    const domain = urls.length ? new URL(urls[0]).hostname.replace(/\.$/, '') : storedDomain(source.domain)
    const primaryUrl = series ?? chapter
    const relatedUrl = primaryUrl && (weakChapterSeriesCandidate(primaryUrl) ?? primaryUrl)
    const relatedKey = relatedUrl ? JSON.stringify([source.workId, relatedUrl]) : null
    for (const url of urls) indexSource(exact, url, source.id)
    if (relatedKey) indexSource(related, relatedKey, source.id)
    const searchText = normalizeSearchText([domain ?? 'Sem domínio', entry.workTitle, source.name,
      source.domain, source.language, source.translatorGroup, source.seriesUrl, source.lastReadUrl].join(' '))
    const timestamp = source.lastUsedAt ? Date.parse(source.lastUsedAt) : NaN
    return { entry, domain, urls, relatedKey, searchText, lastUsed: Number.isFinite(timestamp) ? timestamp : null }
  })

  return index.map(({ entry, domain, urls, relatedKey, searchText, lastUsed }) => ({
    ...entry, domain, searchText, lastUsed,
    duplicate: urls.some((url) => (exact.get(url)?.size ?? 0) > 1)
      || (relatedKey !== null && (related.get(relatedKey)?.size ?? 0) > 1)
  })).sort((a, b) => collator.compare(a.workTitle, b.workTitle)
    || Number(b.source.isPreferred) - Number(a.source.isPreferred)
    || collator.compare(a.source.name ?? '', b.source.name ?? '')
    || a.source.id.localeCompare(b.source.id))
}

export function groupLibrarySources(entries: readonly IndexedLibrarySource[], query: string): LibrarySourceGroup[] {
  const words = normalizeSearchText(query).split(' ').filter(Boolean)
  const groups = new Map<string | null, LibrarySourceGroup & { workIds: Set<string> }>()
  for (const entry of entries) {
    if (!words.every((word) => entry.searchText.includes(word))) continue
    let group = groups.get(entry.domain)
    if (!group) {
      group = { domain: entry.domain, entries: [], workIds: new Set(), workCount: 0, preferredCount: 0, lastUsed: null }
      groups.set(entry.domain, group)
    }
    group.entries.push(entry)
    group.workIds.add(entry.source.workId)
    group.workCount = group.workIds.size
    if (entry.source.isPreferred) group.preferredCount += 1
    if (entry.lastUsed !== null && (group.lastUsed === null || entry.lastUsed > group.lastUsed)) group.lastUsed = entry.lastUsed
  }
  return [...groups.values()].sort((a, b) => a.domain === null ? 1 : b.domain === null ? -1 : collator.compare(a.domain, b.domain))
}

function indexSource(index: Map<string, Set<string>>, key: string, id: string): void {
  const ids = index.get(key) ?? new Set()
  ids.add(id)
  index.set(key, ids)
}

function storedDomain(value: string): string | null {
  const domain = value.trim().replace(/\.$/, '')
  if (!domain.includes('.') || !/^[\p{L}\p{N}.-]+$/u.test(domain)) return null
  const url = normalizeSourceUrl(`https://${domain}`)
  return url ? new URL(url).hostname : null
}
