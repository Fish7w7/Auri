import { z } from 'zod'
import type { PublishedChapter } from '@shared/chapter-tracking'
import { normalizeChapterInput } from '@shared/utils/normalize-chapter'
import { ChapterCheckError, type ChapterSite, type JsonRequest, type SeriesDetails } from './chapter-site'

const ORIGIN = 'https://toonlivre.net'
const PAGE_SIZE = 100
const MAX_PAGES = 50
/** Rotas do próprio site que ocupam o lugar do slug em `/:slug/:capítulo`. */
const RESERVED_SEGMENTS = new Set([
  'api', 'admin', 'assets', 'cdn-cgi', 'favorites', 'manga', 'password-reset', 'profile', 'read', 'vip'
])

const chapterSchema = z.object({
  id: z.string().min(1),
  number: z.union([z.string(), z.number()]).transform((value) => String(value).trim()).pipe(z.string().min(1))
})
const seriesSchema = z.object({
  id: z.string().regex(/^[\w-]{1,100}$/),
  chapters: z.array(chapterSchema).default([]),
  totalChapters: z.number().int().nonnegative().optional()
})
const pageSchema = z.object({
  chapters: z.array(chapterSchema),
  pagination: z.object({ totalItems: z.number().int().nonnegative(), hasNextPage: z.boolean() })
})
const textList = z.array(z.string().trim().max(120)).max(60).catch([]).transform((items) => [...new Set(items.filter(Boolean))])
const optionalText = (max: number) => z.string().trim().max(max).nullable().catch(null).default(null).transform((value) => value || null)
const detailsSchema = z.object({
  title: z.string().min(1),
  genres: textList.default([]),
  authors: textList.default([]),
  artists: textList.default([]),
  description: optionalText(20_000),
  alternativeTitle: optionalText(300),
  status: optionalText(40),
  releaseYear: z.coerce.string().regex(/^(?:19|20)\d{2}$/).nullable().catch(null).default(null)
})
const PUBLICATION_STATUS: Record<string, SeriesDetails['publicationStatus']> = {
  ongoing: 'ongoing', completed: 'completed', hiatus: 'hiatus', cancelled: 'cancelled', canceled: 'cancelled', dropped: 'cancelled'
}
type ApiChapter = z.infer<typeof chapterSchema>

/**
 * A página da obra monta a lista com estas respostas públicas. O catálogo vem inteiro em
 * `manga-by-slug`, com `totalChapters` para conferência; a paginação cobre respostas parciais.
 */
export const toonLivre: ChapterSite = {
  name: 'ToonLivre',
  hosts: ['toonlivre.net', 'www.toonlivre.net'],
  readsPages: true,

  seriesUrl(url) {
    const slug = url.pathname.split('/').find(Boolean)?.toLocaleLowerCase('en-US')
    return slug && /^[a-z0-9-]+$/.test(slug) && !RESERVED_SEGMENTS.has(slug) ? `${ORIGIN}/${slug}` : null
  },

  async listChapters(seriesUrl, request) {
    const slug = new URL(seriesUrl).pathname.slice(1)
    const series = parse(seriesSchema, await request(`${ORIGIN}/api/manga-by-slug/${slug}`))
    const entries = series.chapters.length === series.totalChapters
      ? series.chapters
      : await listPages(series.id, request)
    // Uma obra acompanhada sem nenhum capítulo indica resposta parcial, não leitura em dia.
    if (!entries.length) throw new ChapterCheckError('incomplete')
    return entries.map((entry) => toPublishedChapter(seriesUrl, entry.number))
  },

  async seriesDetails(seriesUrl, request) {
    const slug = new URL(seriesUrl).pathname.slice(1)
    const details = parse(detailsSchema, await request(`${ORIGIN}/api/manga-by-slug/${slug}`))
    return {
      genres: details.genres, authors: details.authors, artists: details.artists, description: details.description,
      alternativeTitle: details.alternativeTitle, startYear: details.releaseYear,
      publicationStatus: PUBLICATION_STATUS[details.status?.toLocaleLowerCase('en-US') ?? ''] ?? null
    }
  },

  chapterFromPage(seriesUrl, label) {
    const raw = label.trim()
    return raw ? toPublishedChapter(seriesUrl, raw) : null
  }
}

async function listPages(seriesId: string, request: JsonRequest): Promise<ApiChapter[]> {
  const entries = new Map<string, ApiChapter>()
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const { chapters, pagination } = parse(pageSchema, await request(
      `${ORIGIN}/api/mangas/${seriesId}/chapters-paginated?page=${page}&limit=${PAGE_SIZE}&sort=asc&search=`
    ))
    for (const chapter of chapters) entries.set(chapter.id, chapter)
    if (pagination.hasNextPage) continue
    if (entries.size !== pagination.totalItems) break
    return [...entries.values()]
  }
  throw new ChapterCheckError('incomplete')
}

function toPublishedChapter(seriesUrl: string, raw: string): PublishedChapter {
  const { label, number } = normalizeChapterInput(raw)
  // O site publica capítulos inteiros com dois dígitos (`/01`) e decimais com ponto (`/40.5`).
  const segment = number !== null && Number.isInteger(number) ? label.padStart(2, '0') : label
  return { label, number, url: `${seriesUrl}/${encodeURIComponent(segment)}` }
}

function parse<T>(schema: z.ZodType<T, unknown>, value: unknown): T {
  const result = schema.safeParse(value)
  if (!result.success) throw new ChapterCheckError('unreadable')
  return result.data
}
