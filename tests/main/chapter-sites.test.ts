import { describe, expect, it } from 'vitest'
import { createJsonRequest, type ChapterCheckError } from '@main/services/chapter-tracking/chapter-site'
import { lycanToons } from '@main/services/chapter-tracking/lycantoons'
import { toonLivre } from '@main/services/chapter-tracking/toonlivre'
import type { PageTransport, PageTransportResponse } from '@main/services/url-metadata/types'
import { DomainError } from '@shared/errors/domain-error'

const SERIES = 'https://toonlivre.net/de-volta-para-chanbi'
const json = (body: unknown, statusCode = 200): PageTransportResponse => ({
  statusCode, headers: { 'content-type': 'application/json; charset=utf-8' }, body: Buffer.from(JSON.stringify(body))
})
const html = (statusCode = 200, headers: Record<string, string> = {}): PageTransportResponse => ({
  statusCode, headers: { 'content-type': 'text/html; charset=utf-8', ...headers }, body: Buffer.from('<!doctype html><title>Página</title>')
})

/** Campos no formato observado em `GET /api/manga-by-slug/de-volta-para-chanbi`, reduzidos. */
const entry = (number: string) => ({ id: `id-${number}`, number, title: `Capítulo ${number}`, timestamp: 1_760_000_000_000, pageCount: 12 })
const series = (chapters: unknown[], totalChapters = chapters.length) => ({
  id: 'PWGScwuVRuXvyU2Kx8y3', slug: 'de-volta-para-chanbi', title: 'De Volta para Chanbi', chapters, totalChapters, registeredUsersOnly: false
})

function listFrom(respond: (url: URL) => PageTransportResponse | Promise<PageTransportResponse>) {
  const requests: string[] = []
  const transport: PageTransport = { request: async (url) => { requests.push(url); return respond(new URL(url)) } }
  return { requests, result: toonLivre.listChapters!(SERIES, createJsonRequest(transport)) }
}

const reasonOf = (respond: () => PageTransportResponse) => listFrom(respond).result.then(
  () => 'sucesso', (error: ChapterCheckError) => error.reason
)

describe('adaptador do ToonLivre', () => {
  it('reconhece a obra pelo endereço dela ou de qualquer capítulo', () => {
    for (const path of ['/de-volta-para-chanbi', '/de-volta-para-chanbi/', '/de-volta-para-chanbi/01', '/De-Volta-Para-Chanbi/40.5?x=1#p']) {
      expect(toonLivre.seriesUrl(new URL(path, 'https://www.toonlivre.net'))).toBe(SERIES)
    }
    for (const path of ['/', '/vip', '/api/mangas']) expect(toonLivre.seriesUrl(new URL(path, 'https://toonlivre.net'))).toBeNull()
  })

  it('lê a lista completa em uma consulta e monta o endereço real de cada capítulo', async () => {
    const { requests, result } = listFrom(() => json(series([entry('71'), entry('40.5'), entry('02'), entry('01')])))
    expect(await result).toEqual([
      { label: '71', number: 71, url: `${SERIES}/71` },
      { label: '40.5', number: 40.5, url: `${SERIES}/40.5` },
      { label: '2', number: 2, url: `${SERIES}/02` },
      { label: '1', number: 1, url: `${SERIES}/01` }
    ])
    expect(requests).toEqual(['https://toonlivre.net/api/manga-by-slug/de-volta-para-chanbi'])
  })

  it('percorre a paginação quando a resposta inicial é parcial', async () => {
    const all = Array.from({ length: 130 }, (_, index) => entry(String(index + 1)))
    const { requests, result } = listFrom((url) => {
      if (url.pathname.startsWith('/api/manga-by-slug/')) return json(series(all.slice(0, 20), 130))
      const page = Number(url.searchParams.get('page'))
      return json({ chapters: all.slice((page - 1) * 100, page * 100), pagination: { currentPage: page, totalItems: 130, hasNextPage: page < 2 } })
    })
    expect(await result).toHaveLength(130)
    expect(requests).toHaveLength(3)
  })

  it('recusa listas que não fecham com o total informado', async () => {
    const { result } = listFrom((url) => url.pathname.startsWith('/api/manga-by-slug/')
      ? json(series([entry('1')], 50))
      : json({ chapters: [entry('1')], pagination: { totalItems: 50, hasNextPage: false } }))
    await expect(result).rejects.toMatchObject({ reason: 'incomplete' })
    expect(await reasonOf(() => json(series([])))).toBe('incomplete')
  })

  it.each([
    ['página genérica com status 200', () => html(), 'unreadable'],
    ['JSON de outro formato', () => json({ ok: true }), 'unreadable'],
    ['capítulo sem número', () => json(series([{ id: 'a' }])), 'unreadable'],
    ['desafio antirrobô', () => html(403, { 'cf-mitigated': 'challenge' }), 'blocked'],
    ['redirecionamento', () => html(302), 'blocked'],
    ['login obrigatório', () => json({ error: 'login' }, 401), 'login_required'],
    ['obra só para cadastrados (resposta real do ToonLivre)', () => json({ error: 'Esta obra está disponível apenas para usuários cadastrados.', requiresAuth: true }, 403), 'login_required'],
    ['obra restrita a administradores (resposta real do ToonLivre)', () => json({ error: 'Esta obra está disponível apenas para administradores.', requiresAdmin: true }, 403), 'restricted'],
    ['recusa sem indicar login', () => json({ error: 'Acesso negado' }, 403), 'blocked'],
    ['obra inexistente', () => json({ error: 'Manga não encontrado' }, 404), 'not_found'],
    ['limite de consultas', () => json({}, 429), 'rate_limited'],
    ['erro do site', () => html(502), 'site_error']
  ])('nunca confunde %s com leitura em dia', async (_name, respond, reason) => {
    expect(await reasonOf(respond)).toBe(reason)
  })

  it('distingue falta de conexão e demora', async () => {
    const failing = (error: Error) => reasonOf(() => { throw error })
    expect(await failing(new DomainError('URL_FETCH_FAILED', 'x', { offline: true }))).toBe('offline')
    expect(await failing(new DomainError('URL_FETCH_TIMEOUT', 'x'))).toBe('timeout')
  })
})

describe('LycanToons', () => {
  it('reconhece o endereço, mas não oferece consulta', () => {
    const url = 'https://lycantoons.com/series/de-volta-para-chanbi'
    expect(lycanToons.seriesUrl(new URL(`${url}/1`))).toBe(url)
    expect(lycanToons.seriesUrl(new URL('https://lycantoons.com/'))).toBeNull()
    expect(lycanToons.listChapters).toBeUndefined()
  })
})
