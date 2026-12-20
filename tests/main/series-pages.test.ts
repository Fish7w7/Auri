import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SeriesPageRepository } from '@main/database/repositories/series-page-repository'
import { SeriesPageService } from '@main/services/series-page/series-page-service'
import { extractSeriesEvidence } from '@main/services/url-metadata/page-metadata-extractor'
import { createDomainFixture } from '../fixtures/domain-fixture'

type DomainFixture = ReturnType<typeof createDomainFixture>
import { TestLogger } from '../fixtures/test-logger'
import { DomainError } from '@shared/errors/domain-error'

const MARQUES = 'https://toonlivre.net/lendario-filho-mais-novo-da-casa-do-marques'
const chapterPage = (seriesUrl: string, title = 'Obra') => `<html><head><title>${title} - Capítulo 134 | ToonLivre</title>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Chapter","name":"Capítulo 134",
"isPartOf":{"@type":"ComicSeries","name":"${title}","url":"${seriesUrl}"}}</script></head><body></body></html>`

describe('página da obra para Continuar lendo', () => {
  let fixture: DomainFixture
  let requests: string[]
  let pages: Map<string, string>
  let offline: boolean
  let service: SeriesPageService
  let repository: SeriesPageRepository

  function build() {
    repository = new SeriesPageRepository(fixture.db)
    service = new SeriesPageService(fixture.repositories.sources, repository, {
      async fetch(url) {
        requests.push(url)
        if (offline) throw new Error('offline')
        const html = pages.get(url)
        if (html === undefined) throw new DomainError('URL_NOT_FOUND', '404')
        return { requestedUrl: url, finalUrl: url, contentType: 'text/html', html }
      }
    }, new TestLogger(), { requestIntervalMs: 0, scheduleDelayMs: 0 })
  }

  beforeEach(() => {
    fixture = createDomainFixture()
    requests = []
    pages = new Map()
    offline = false
    build()
  })
  afterEach(() => { service.dispose(); if (fixture.db.open) fixture.db.close() })

  function addSource(title: string, seriesUrl: string | null, lastReadUrl: string | null = null) {
    const work = fixture.services.works.createWork({ title, mediaType: 'manhwa', userStatus: 'reading', chapter: '134' })
    const source = fixture.services.sources.createSource({ workId: work.id, seriesUrl, lastReadUrl })
    return { work, source }
  }
  const destination = async (workId: string, sourceId: string, resolve = false) =>
    (await service.listForWork({ workId, resolve }))[sourceId]

  it('usa direto a página da obra cadastrada e ignora o capítulo mais recente da extensão', async () => {
    const { work, source } = addSource('Nano Machine', 'https://toonlivre.net/nanotecnologia-marcial', 'https://toonlivre.net/nanotecnologia-marcial/343')
    expect(await destination(work.id, source.id)).toEqual({ sourceId: source.id, url: 'https://toonlivre.net/nanotecnologia-marcial', state: 'resolved', evidence: 'registered' })
    fixture.services.sources.updateSource({ id: source.id, lastReadUrl: 'https://toonlivre.net/nanotecnologia-marcial/344' })
    await service.resolveAll()
    expect((await destination(work.id, source.id))?.url).toBe('https://toonlivre.net/nanotecnologia-marcial')
    expect(requests).toEqual([])
  })

  it('resolve um cadastro antigo feito com o capítulo 134 sem alterar o endereço original', async () => {
    pages.set(`${MARQUES}/134`, chapterPage(MARQUES, 'Lendário Filho Mais Novo da Casa do Marquês'))
    const { work, source } = addSource('Lendário Filho Mais Novo da Casa do Marquês', `${MARQUES}/134`)
    // Antes de conferir, o formato do site já indica a obra, nunca o capítulo.
    expect(await destination(work.id, source.id)).toMatchObject({ url: MARQUES, state: 'pending', evidence: 'site_pattern' })

    await service.resolveAll()
    expect(await destination(work.id, source.id)).toMatchObject({ url: MARQUES, state: 'resolved', evidence: 'json_ld' })
    expect(requests).toEqual([`${MARQUES}/134`])
    const [stored] = fixture.services.sources.listByWork({ workId: work.id })
    expect(stored).toMatchObject({ seriesUrl: `${MARQUES}/134`, lastReadUrl: null })
    expect(fixture.services.works.getWork({ workId: work.id }).lastReadChapter?.label).toBe('134')

    // Idempotente: reabrir o app não repete a consulta nem duplica fontes.
    build()
    await service.resolveAll()
    await service.resolveAll()
    expect(requests).toHaveLength(1)
    expect(fixture.services.sources.listByWork({ workId: work.id })).toHaveLength(1)
    expect(repository.listAll()).toHaveLength(1)
  })

  it('confere na hora quem pede Continuar lendo antes da atualização automática', async () => {
    pages.set(`${MARQUES}/134`, chapterPage(MARQUES))
    const { work, source } = addSource('Marquês', `${MARQUES}/134`)
    expect(await destination(work.id, source.id, true)).toMatchObject({ url: MARQUES, state: 'resolved', evidence: 'json_ld' })
  })

  it('não confia no palpite quando a página aponta para outra obra', async () => {
    pages.set(`${MARQUES}/134`, chapterPage('https://toonlivre.net/outra-obra'))
    const { work, source } = addSource('Marquês', `${MARQUES}/134`)
    await service.resolveAll()
    expect(await destination(work.id, source.id)).toEqual({ sourceId: source.id, url: null, state: 'unresolved', evidence: null })
  })

  it('sem rede, mantém o formato do site e tenta de novo na próxima abertura', async () => {
    offline = true
    const { work, source } = addSource('Marquês', `${MARQUES}/134`)
    await service.resolveAll()
    await service.resolveAll()
    expect(requests).toHaveLength(1)
    expect(await destination(work.id, source.id)).toMatchObject({ url: MARQUES, state: 'pending' })
    offline = false
    pages.set(`${MARQUES}/134`, chapterPage(MARQUES))
    build()
    await service.resolveAll()
    expect(await destination(work.id, source.id)).toMatchObject({ url: MARQUES, state: 'resolved' })
  })

  it('cada fonte tem a sua página e nunca consulta LycanToons', async () => {
    const { work, source } = addSource('Chanbi', 'https://toonlivre.net/de-volta-para-chanbi')
    const lycan = fixture.services.sources.createSource({ workId: work.id, seriesUrl: 'https://lycantoons.com/series/de-volta-para-chanbi/12' })
    await service.resolveAll()
    const pagesOfWork = await service.listForWork({ workId: work.id })
    expect(pagesOfWork[source.id]?.url).toBe('https://toonlivre.net/de-volta-para-chanbi')
    expect(pagesOfWork[lycan.id]).toMatchObject({ url: 'https://lycantoons.com/series/de-volta-para-chanbi', state: 'resolved', evidence: 'site_pattern' })
    expect(requests).toEqual([])
  })

  it('em sites desconhecidos só aceita a obra com evidência da própria página', async () => {
    pages.set('https://reader.example/minha-obra/capitulo-7', chapterPage('https://reader.example/minha-obra'))
    const confirmed = addSource('Confirmada', 'https://reader.example/minha-obra/capitulo-7')
    const unknown = addSource('Sem evidência', 'https://other.example/outra-serie/capitulo-3')
    pages.set('https://other.example/outra-serie/capitulo-3', '<html><title>Capítulo 3</title></html>')
    const registered = addSource('Cadastrada pela série', 'https://reader.example/outra-obra')
    await service.resolveAll()
    expect(await destination(confirmed.work.id, confirmed.source.id)).toMatchObject({ url: 'https://reader.example/minha-obra', evidence: 'json_ld' })
    expect(await destination(unknown.work.id, unknown.source.id)).toMatchObject({ url: null, state: 'unresolved' })
    expect(await destination(registered.work.id, registered.source.id)).toMatchObject({ url: 'https://reader.example/outra-obra', evidence: 'registered' })
  })

  it('página inexistente é resposta definitiva: não é consultada de novo a cada abertura', async () => {
    const generic = addSource('Removida', 'https://reader.example/minha-obra/capitulo-9')
    const known = addSource('Capítulo removido', `${MARQUES}/999`)
    await service.resolveAll()
    build()
    await service.resolveAll()
    expect(requests).toHaveLength(2)
    expect(await destination(generic.work.id, generic.source.id)).toMatchObject({ url: null, state: 'unresolved' })
    expect(await destination(known.work.id, known.source.id)).toMatchObject({ url: MARQUES, state: 'resolved', evidence: 'site_pattern' })
  })

  it('corrigir o endereço da fonte refaz a decisão só daquela fonte', async () => {
    pages.set('https://other.example/outra-serie/capitulo-3', '<html></html>')
    const { work, source } = addSource('Sem evidência', 'https://other.example/outra-serie/capitulo-3')
    await service.resolveAll()
    expect((await destination(work.id, source.id))?.state).toBe('unresolved')
    fixture.services.sources.updateSource({ id: source.id, seriesUrl: 'https://other.example/outra-serie' })
    expect(await destination(work.id, source.id)).toMatchObject({ url: 'https://other.example/outra-serie', state: 'resolved', evidence: 'registered' })
  })

  it('lê isPartOf em objeto, texto e @graph, relativo à página', () => {
    const html = `<script type="application/ld+json">{"@graph":[{"@type":"Chapter","isPartOf":"/obra"},{"isPartOf":[{"@id":"https://a.example/x"}]}]}</script>`
    expect(extractSeriesEvidence(html, 'https://a.example/obra/1')).toEqual(['https://a.example/obra', 'https://a.example/x'])
    expect(extractSeriesEvidence('<script type="application/ld+json">{inválido</script>', 'https://a.example/')).toEqual([])
  })
})
