import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { WorkEnrichmentService } from '@main/services/enrichment/work-enrichment-service'
import type { PageTransport } from '@main/services/url-metadata/types'
import { DomainError } from '@shared/errors/domain-error'
import { portugueseGenres } from '@shared/genres'
import { createDomainFixture } from '../fixtures/domain-fixture'

type Reply = Record<string, unknown> | number | 'offline' | 'restricted'
const full = { id: 'x', title: 'Obra', genres: ['Ação', 'Drama', 'Ação'], authors: ['Autora'], artists: ['Artista'], description: 'Um <b>erudito</b> viaja.', alternativeTitle: 'Tale of a Scribe', status: 'Ongoing', releaseYear: '2020' }

describe('dados da obra vindos da própria fonte', () => {
  let fixture: ReturnType<typeof createDomainFixture>
  let replies: Map<string, Reply>
  let requests: string[]
  let onRequest: (slug: string) => void | Promise<void>

  beforeEach(() => {
    replies = new Map(); requests = []; onRequest = () => undefined
    const transport: PageTransport = { request: async (url) => {
      const slug = new URL(url).pathname.split('/').at(-1)!
      requests.push(slug); await onRequest(slug)
      const reply = replies.get(slug) ?? full
      if (reply === 'offline') throw new DomainError('URL_FETCH_FAILED', 'x', { offline: true })
      const body = reply === 'restricted' ? { error: 'x', requiresAdmin: true } : typeof reply === 'number' ? {} : reply
      return { statusCode: reply === 'restricted' ? 403 : typeof reply === 'number' ? reply : 200, headers: { 'content-type': 'application/json' }, body: Buffer.from(JSON.stringify(body)) }
    } }
    fixture = createDomainFixture(':memory:', transport)
  })
  afterEach(() => fixture.db.close())

  const add = (slug: string, patch: Record<string, unknown> = {}, host = 'toonlivre.net') => {
    const work = fixture.services.works.createWork({ title: slug, mediaType: 'manhwa', userStatus: 'reading', ...patch })
    fixture.services.sources.createSource({ workId: work.id, seriesUrl: `https://${host}/${slug}/12` })
    return work
  }
  const service = (): WorkEnrichmentService => fixture.services.enrichment
  const details = (workId: string) => fixture.services.details.getDetails({ workId })
  const genres = (workId: string) => details(workId).genres.map((genre) => genre.name).sort()

  it('só grava depois da revisão e não mexe em progresso nem na data de atualização', async () => {
    const work = add('obra', { chapter: '196' })
    const before = details(work.id).work
    await service().collect()
    expect(service().getState()).toMatchObject({ phase: 'ready', total: 1, done: 1, proposals: [{ workId: work.id, genres: ['Ação', 'Drama'], description: 'Um erudito viaja.', alternativeTitle: 'Tale of a Scribe', startDate: '2020', publicationStatus: 'ongoing' }] })
    expect(genres(work.id)).toEqual([])

    expect(service().apply({ workIds: [work.id] })).toEqual({ updated: 1 })
    expect(genres(work.id)).toEqual(['Ação', 'Drama'])
    const after = details(work.id)
    expect(after.work).toMatchObject({ title: 'obra', description: 'Um erudito viaja.', lastReadChapter: { label: '196' }, updatedAt: before.updatedAt })
    expect(after.aliases.map((alias) => alias.name)).toEqual(['Tale of a Scribe'])
    expect(after.creators.map(({ name, role }) => [name, role]).sort()).toEqual([['Artista', 'artist'], ['Autora', 'author']])
    expect(service().summary()).toEqual({ incomplete: 0, supported: 0 })
    expect(service().getState().proposals).toEqual([])
  })

  it('preenche só o que falta e respeita o que a pessoa editou', async () => {
    const written = add('com-sinopse', { description: 'Minha sinopse' })
    const cleared = add('limpa')
    fixture.services.works.updateWork({ id: cleared.id, description: null })
    await service().collect()
    expect(service().getState().proposals.map(({ workId, description }) => [workId, description])).toEqual(expect.arrayContaining([[written.id, null], [cleared.id, null]]))
    service().apply({ workIds: [written.id, cleared.id] })
    expect(details(written.id).work.description).toBe('Minha sinopse')
    expect(details(cleared.id).work.description).toBeNull()
  })

  it('confere de novo o que está vazio se a obra mudou durante a revisão', async () => {
    const work = add('obra'); const gone = add('apagada')
    await service().collect()
    fixture.services.works.updateWork({ id: work.id, description: 'Escrita agora' })
    fixture.services.works.moveToTrash({ workId: gone.id })
    expect(service().apply({ workIds: [work.id, gone.id] })).toEqual({ updated: 1 })
    expect(details(work.id).work.description).toBe('Escrita agora')
  })

  it('ignora sites que não autorizam consultas e obras já completas', async () => {
    add('lycan', {}, 'lycantoons.com')
    expect(service().summary()).toEqual({ incomplete: 1, supported: 0 })
    await service().collect()
    expect(requests).toEqual([])
  })

  it('segue depois de uma obra restrita e para quando a internet cai', async () => {
    for (const slug of ['a', 'b', 'c', 'd']) add(slug)
    const order: string[] = []; onRequest = (slug) => { order.push(slug); if (order.length === 1) replies.set(slug, 'restricted'); if (order.length === 3) replies.set(slug, 'offline') }
    await service().collect()
    expect(order).toHaveLength(3)
    expect(service().getState()).toMatchObject({ done: 4, proposals: [{}], failures: [{ reason: 'restricted' }, { reason: 'offline' }, { reason: 'offline' }] })
  })

  it('cancelar mantém o que já foi encontrado e encerra as consultas', async () => {
    for (const slug of ['a', 'b', 'c']) add(slug)
    onRequest = () => { if (requests.length === 2) service().cancel() }
    await service().collect()
    expect(requests).toHaveLength(2)
    expect(service().getState()).toMatchObject({ phase: 'ready', proposals: [{}] })
  })

  it('conta à parte a obra que a fonte também não descreve e tolera campos inesperados', async () => {
    add('vazia'); replies.set('vazia', { id: 'x', title: 'Vazia', genres: 'ação', description: 7, releaseYear: 'ontem' })
    await service().collect()
    expect(service().getState()).toMatchObject({ withoutData: 1, proposals: [], failures: [] })
  })

  it('junta gêneros em inglês de importações antigas com os da fonte', async () => {
    const old = fixture.services.details.createDetailed({ title: 'Antiga', mediaType: 'manhwa', userStatus: 'reading', description: 'x', genres: ['Action', 'Drama'] })
    const work = add('nova')
    await service().collect(); service().apply({ workIds: [work.id] })
    expect(genres(old.work.id)).toEqual(['Ação', 'Drama'])
    expect(fixture.repositories.genres.listAll().map((genre) => genre.name)).toEqual(['Ação', 'Drama'])
  })

  it('recusa identificadores fora da revisão', async () => {
    add('obra'); await service().collect()
    expect(service().apply({ workIds: [crypto.randomUUID()] })).toEqual({ updated: 0 })
    expect(() => service().apply({ workIds: [] })).toThrow()
  })

  it('traduz e remove repetidos sem inventar gêneros', () => {
    expect(portugueseGenres(['Sci-Fi', ' Action ', 'ação', 'Wuxia', ''])).toEqual(['Ficção Científica', 'Ação', 'Wuxia'])
  })
})
