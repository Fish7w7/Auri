import { normalizeSearchText } from './normalize-search-text'

export interface ComparablePageTitleInput {
  title?: string | null
  siteName?: string | null
  siteNames?: readonly (string | null | undefined)[]
  domain?: string | null
}

export function comparablePageTitles(input: ComparablePageTitleInput): string[] {
  return [...new Set(humanPageTitles(input).map(normalizeSearchText).filter(Boolean))]
}

export function preferredHumanPageTitle(input: ComparablePageTitleInput): string | null {
  return humanPageTitles(input).at(-1) ?? null
}

export function humanPageTitles(input: ComparablePageTitleInput): string[] {
  const title = input.title?.trim()
  if (!title) return []

  const variants = new Set<string>([title])
  const siteLabels = [input.siteName, ...(input.siteNames ?? []), domainLabel(input.domain)]
    .map((value) => value ? normalizeSearchText(value) : '')
    .filter(Boolean)

  let pending = [title]
  while (pending.length) {
    const next: string[] = []
    for (const value of pending) {
      const candidates = [stripKnownSiteSuffix(value, siteLabels), stripPromotionalSuffix(value), stripChapterSuffix(value), stripTruncatedChapterSuffix(value)]
      for (const candidate of candidates) {
        if (!candidate || candidate === value || variants.has(candidate)) continue
        variants.add(candidate)
        next.push(candidate)
      }
    }
    pending = next
  }

  return [...variants]
}

/**
 * Título já salvo na biblioteca. Exige evidência de que ele veio de uma página: o nome de uma fonte
 * da própria obra no fim ou um capítulo separado por traço ou barra. Sem isso, volta intacto.
 */
export function cleanSavedWorkTitle(title: string, sources: readonly { name: string | null; domain: string }[]): string {
  if (!sources.length) return title
  const siteNames = sources.flatMap((source) => [source.name, source.domain, domainLabel(source.domain)])
  const labels = siteNames.map((value) => value ? normalizeSearchText(value) : '').filter(Boolean)
  if (stripKnownSiteSuffix(title.trim(), labels)) return preferredHumanPageTitle({ title, siteNames }) ?? title
  return title.match(/^(.*?\S)\s+[-–—|]\s+(?:cap[íi]tulo|chapter)\s*\d+(?:[.,]\d+)?\s*$/iu)?.[1] ?? title
}

function stripKnownSiteSuffix(value: string, siteLabels: string[]): string | null {
  const suffix = value.match(/^(.*?)\s*(?:\||[-–—:])\s*([^|–—:]+)$/u)
  return suffix && siteLabels.includes(normalizeSearchText(suffix[2])) ? suffix[1].trim() : null
}

function stripPromotionalSuffix(value: string): string | null {
  const suffix = value.match(/^(.*?)\s+(?:[-–—|:])\s*(?:ler|leia)\s+online(?:\s+gr[aá]tis)?\s*$/iu)
  return suffix?.[1]?.trim() || null
}

function stripChapterSuffix(value: string): string | null {
  const suffix = value.match(/^(.*?)(?:\s*[-–—|:]\s*|\s+)(?:cap(?:[íi]tulo)?\.?|chapter)\s*#?\s*(?:\d+(?:[.,]\d+)?|pr[oó]logo|extra|especial)\s*$/iu)
  return suffix?.[1]?.trim() || null
}

/** Sites encurtam títulos longos no meio do capítulo: “Obra - Capítul…”. */
function stripTruncatedChapterSuffix(value: string): string | null {
  const suffix = value.match(/^(.*?)\s+[-–—|]\s*([\p{L}]*)\.?\s*\d*\s*(?:…|\.{3})$/u)
  if (!suffix) return null
  const label = normalizeSearchText(suffix[2])
  return 'capitulo'.startsWith(label) || 'chapter'.startsWith(label) ? suffix[1].trim() || null : null
}

function domainLabel(domain: string | null | undefined): string | null {
  if (!domain) return null
  const hostname = domain.replace(/^www\./i, '').split(':')[0]
  return hostname.split('.')[0] || null
}
