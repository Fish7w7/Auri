import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createMigrations } from '@main/database/migrations'
import { MigrationRunner } from '@main/database/migrations/migration-runner'
import { WorkResolutionRepository } from '@main/database/repositories/work-resolution-repository'
import { createProtocolHandlers } from '@main/protocol/protocol-handlers'
import { ProtocolDispatcher } from '@main/protocol/protocol-dispatcher'
import { createRequest } from '@auri/protocol'
import { WorkResolutionService } from '@main/services/work-resolution-service'
import type { PageTransport, PageTransportResponse } from '@main/services/url-metadata/types'
import { DomainError } from '@shared/errors/domain-error'
import { createDomainFixture } from '../fixtures/domain-fixture'
import { TestLogger } from '../fixtures/test-logger'

type Reply = string[] | number | 'offline' | 'timeout' | 'restricted'

class ToonLivreStub implements PageTransport {
  readonly replies = new Map<string, Reply>()
  readonly requests: string[] = []
  active = 0
  peak = 0
  beforeReply: (slug: string) => void | Promise<void> = () => undefined

  async request(url: string): Promise<PageTransportResponse> {
    const { hostname, pathname } = new URL(url)
    expect(hostname).toBe('toonlivre.net')
    const slug = pathname.split('/').at(-1)!
    this.requests.push(slug)
    this.peak = Math.max(this.peak, ++this.active)
    await new Promise((resolve) => setTimeout(resolve, 1))
    await this.beforeReply(slug)
    this.active -= 1
    const reply = this.replies.get(slug) ?? 404
    if (reply === 'offline') throw new DomainError('URL_FETCH_FAILED', 'x', { offline: true })
    if (reply === 'timeout') throw new DomainError('URL_FETCH_TIMEOUT', 'x')
    const body = Array.isArray(reply)
      ? { id: slug, chapters: reply.map((number) => ({ id: number, number })), totalChapters: reply.length }
      : reply === 'restricted' ? { error: 'x', requiresAdmin: true } : { error: 'falha' }
    return {
      statusCode: Array.isArray(reply) ? 200 : reply === 'restricted' ? 403 : reply,
      headers: { 'content-type': 'application/json' }, body: Buffer.from(JSON.stringify(body))
    }
  }
}

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => String(from + index))

describe('verificação de capítulos', () => {
  let site: ToonLivreStub
  let fixture: ReturnType<typeof createDomainFixture>
  const cleanup: Array<() => void> = []

  beforeEach(() => { site = new ToonLivreStub(); fixture = createDomainFixture(':memory:', site) })
  afterEach(() => { if (fixture.db.open) fixture.db.close(); for (const close of cleanup.splice(0)) close() })

  function addWork(slug: string, options: { chapter?: string; status?: 'reading' | 'completed' | 'paused'; url?: string; preferred?: boolean; hidden?: boolean } = {}) {
    const work = fixture.services.works.createWork({
      title: slug, mediaType: 'manhwa', userStatus: options.status ?? 'reading', hiddenFromHome: options.hidden,
      ...(options.chapter ? { chapter: options.chapter } : {})
    })
    const source = fixture.services.sources.createSource({
      workId: work.id, seriesUrl: options.url ?? `https://toonlivre.net/${slug}/01`, isPreferred: options.preferred
    })
    return { work, source }
  }
  const overview = () => fixture.services.chapters.overview()
  const tracking = () => overview().tracking
  const pendingOf = (workId: string) => tracking()[workId]?.pending
  const library = (query: Record<string, unknown> = {}) => fixture.services.library.queryWorks(query).map(({ title }) => title)

  it('a Home reúne as obras em Esperando que voltaram a ter capítulo', async () => {
    const waiting = (slug: string, chapter: string, patch = {}) => { const { work } = addWork(slug, { chapter, ...patch }); fixture.services.works.updateWork({ id: work.id, userStatus: 'waiting' }); return work }
    const back = waiting('voltou', '10'); waiting('em-dia', '12'); waiting('oculta', '10', { hidden: true }); addWork('lendo', { chapter: '10' })
    for (const slug of ['voltou', 'em-dia', 'oculta', 'lendo']) site.replies.set(slug, ['10', '11', '12'])
    expect(fixture.services.library.getHome().returned).toEqual([])
    await fixture.services.chapters.runCheck()
    expect(fixture.services.library.getHome().returned.map((work) => work.id)).toEqual([back.id])
  })

  it('uma obra restrita pelo site não interrompe a verificação das outras', async () => {
    const works = Array.from({ length: 10 }, (_, index) => addWork(`obra-${index}`, { chapter: '1' }).work)
    works.forEach((_, index) => site.replies.set(`obra-${index}`, index === 2 ? 'restricted' : ['1', '2']))
    await fixture.services.chapters.runCheck()
    expect(site.requests).toHaveLength(10)
    expect(overview().failures).toMatchObject([{ workId: works[2].id, reason: 'restricted' }])
    expect(works.filter((work) => pendingOf(work.id)?.kind === 'pending')).toHaveLength(9)
  })

  it('indica o próximo capítulo publicado da mesma fonte, sem consultar o site', async () => {
    const { work } = addWork('obra', { chapter: '10' })
    const next = (page: string, chapter: string, workId = work.id) => fixture.services.chapters.nextPublished({ workId, pageUrl: page, chapter })
    expect(next('https://toonlivre.net/obra/11', '11')).toBeNull()
    site.replies.set('obra', ['13', '12.5', '11', '10', '09'])
    await fixture.services.chapters.runCheck()
    const requests = site.requests.length
    expect(next('https://toonlivre.net/obra/11', '11')).toMatchObject({ label: '12.5', url: 'https://toonlivre.net/obra/12.5' })
    expect(next('https://www.toonlivre.net/obra/12.5', '12,5')).toMatchObject({ label: '13' })
    expect(next('https://toonlivre.net/obra/13', '13')).toBeNull()
    expect(next('https://toonlivre.net/outra/11', '11')).toBeNull()
    expect(next('https://site.test/obra/11', '11')).toBeNull()
    expect(next('https://toonlivre.net/obra/prologo', 'Prólogo')).toBeNull()
    expect(next('https://toonlivre.net/obra/11', '11', crypto.randomUUID())).toBeNull()
    expect(site.requests).toHaveLength(requests)
  })

  it('verifica todas as obras de uma vez e usa o progresso salvo, não o capítulo do link', async () => {
    const works = Array.from({ length: 12 }, (_, index) => addWork(`obra-${index}`, { chapter: '40' }))
    works.forEach((_, index) => site.replies.set(`obra-${index}`, range(1, 45)))
    expect(tracking()[works[0].work.id]).toMatchObject({ checkedAt: null, pending: null, failure: null })

    await fixture.services.chapters.runCheck()

    expect(site.requests).toHaveLength(12)
    expect(site.peak).toBeLessThanOrEqual(2)
    expect(fixture.services.chapters.getState()).toMatchObject({ running: false, total: 12, done: 12 })
    expect(pendingOf(works[11].work.id)).toEqual({
      kind: 'pending', count: 5, atLeast: false, next: { label: '41', url: 'https://toonlivre.net/obra-11/41' }
    })
    expect(fixture.services.works.getWork({ workId: works[0].work.id }).lastReadChapter?.label).toBe('40')
  })

  it('anuncia na Home o mesmo total que a Biblioteca filtrada mostra, além do limite das prévias', async () => {
    const pending = [5, 4, 9, 1, 0, 12, 5, 6, 30, 7, 5]
    pending.forEach((count, index) => {
      addWork(`obra-${index}`, { chapter: '40', status: index === 10 ? 'paused' : 'reading', hidden: index === 9 })
      site.replies.set(`obra-${index}`, range(1, 40 + count))
    })
    addWork('finalizada', { chapter: '1', status: 'completed' }); site.replies.set('finalizada', range(1, 50))
    addWork('sem-resultado', { chapter: '1' })
    await fixture.services.chapters.runCheck()

    const accumulated = ['obra-0', 'obra-10', 'obra-2', 'obra-5', 'obra-6', 'obra-7', 'obra-8', 'obra-9']
    expect(overview().accumulated).toBe(accumulated.length)
    expect(fixture.services.library.getHome().continueReading).toHaveLength(8)
    expect(library({ pendingChapters: 5 }).sort()).toEqual(accumulated)
    expect(library({ pendingChapters: 1 })).toHaveLength(accumulated.length + 2)
    expect(library({ pendingChapters: 5, userStatuses: ['paused'] })).toEqual(['obra-10'])
    expect(library({ pendingChapters: 5, search: 'obra-8' })).toEqual(['obra-8'])
    expect(fixture.services.library.searchWorks({ query: 'obra', pendingChapters: 5 })).toHaveLength(accumulated.length)
    expect(library()).toHaveLength(13)

    // Mais capítulos primeiro; em dia antes de contagens desconhecidas; empates mantêm a ordem padrão.
    const sorted = library({ sort: 'pending_desc' })
    expect(sorted.slice(0, 3)).toEqual(['obra-8', 'obra-5', 'obra-2'])
    expect(sorted.slice(-3)).toEqual(['obra-4', ...library().filter((title) => ['finalizada', 'sem-resultado'].includes(title))])
    expect(library({ sort: 'pending_desc', limit: 2 })).toEqual(['obra-8', 'obra-5'])
  })

  it('tira a obra do filtro quando ela cai de 5 para 4 pendentes', async () => {
    const { work } = addWork('obra', { chapter: '40' })
    site.replies.set('obra', range(1, 45))
    await fixture.services.chapters.runCheck()
    expect(overview().accumulated).toBe(1)
    fixture.services.progress.updateProgress({ workId: work.id, chapterLabel: '41' })
    expect(overview().accumulated).toBe(0)
    expect(library({ pendingChapters: 5 })).toEqual([])
    expect(library({ pendingChapters: 1 })).toEqual(['obra'])
  })

  it('verifica uma obra individualmente sem tocar nas demais', async () => {
    const first = addWork('primeira', { chapter: '1' }).work
    addWork('segunda', { chapter: '1' })
    site.replies.set('primeira', range(1, 3)); site.replies.set('segunda', range(1, 3))
    expect(fixture.services.chapters.startCheck({ workId: first.id })).toMatchObject({ running: true, workId: first.id, total: 1 })
    await expect.poll(() => fixture.services.chapters.getState().running).toBe(false)
    expect(site.requests).toEqual(['primeira'])
    expect(overview()).toMatchObject({ unchecked: 1, failures: [] })
  })

  it('recalcula sem rede quando o progresso muda no Desktop ou pela extensão', async () => {
    const { work, source } = addWork('obra', { chapter: '40' })
    site.replies.set('obra', range(41, 46))
    await fixture.services.chapters.runCheck()
    expect(pendingOf(work.id)).toMatchObject({ count: 6 })

    const handlers = createProtocolHandlers({
      appVersion: '1.16.0',
      resolution: new WorkResolutionService(new WorkResolutionRepository(fixture.db), fixture.services.sourceIdentity, fixture.services.workEquivalence),
      workContext: fixture.services.workContext,
      progress: fixture.services.progress, works: fixture.services.works, sources: fixture.services.sources,
      desktop: { notifyWorkChanged() {} } as never
    }, () => [])
    await handlers['progress.update']!({ workId: work.id, chapter: { value: '43' }, sourceId: source.id, pageUrl: 'https://toonlivre.net/obra/43' })
    expect(pendingOf(work.id)).toMatchObject({ count: 3, next: { label: '44' } })
    fixture.services.progress.updateProgress({ workId: work.id, chapterLabel: '46' })
    expect(pendingOf(work.id)).toEqual({ kind: 'up_to_date', unnumbered: 0 })
    expect(site.requests).toHaveLength(1)
  })

  describe('lista enviada pela extensão (chapters.report)', () => {
    const dispatcherFor = () => {
      let dispatcher!: ProtocolDispatcher
      dispatcher = new ProtocolDispatcher(createProtocolHandlers({
        appVersion: '1.17.0',
        resolution: new WorkResolutionService(new WorkResolutionRepository(fixture.db), fixture.services.sourceIdentity, fixture.services.workEquivalence),
        workContext: fixture.services.workContext,
        progress: fixture.services.progress, works: fixture.services.works, sources: fixture.services.sources,
        desktop: { notifyWorkChanged() {} } as never, chapters: fixture.services.chapters
      }, () => dispatcher.capabilities), new TestLogger())
      return dispatcher
    }
    const report = (dispatcher: ProtocolDispatcher, params: { workId: string; pageUrl: string; chapters: string[] }) =>
      dispatcher.dispatch(createRequest('report', 'chapters.report', params))

    it('salva a lista de uma obra que exige conta, sem consultar o site, e conta a partir do progresso', async () => {
      const { work } = addWork('lendario-filho-mais-novo-da-casa-do-marques', { chapter: '134' })
      site.replies.set('lendario-filho-mais-novo-da-casa-do-marques', 403)
      await fixture.services.chapters.runCheck()
      expect(tracking()[work.id]).toMatchObject({ pending: null, failure: { reason: 'blocked' } })
      const dispatcher = dispatcherFor()
      expect(dispatcher.capabilities).toContain('chapters.report')
      const before = site.requests.length
      await expect(report(dispatcher, {
        workId: work.id, pageUrl: 'https://toonlivre.net/lendario-filho-mais-novo-da-casa-do-marques',
        chapters: [...range(1, 140), '140', '135.5', 'Especial']
      })).resolves.toMatchObject({ ok: true, result: { availableChapters: 142, pendingChapters: 7 } })
      expect(site.requests).toHaveLength(before)
      expect(tracking()[work.id]).toMatchObject({ failure: null, checkedAt: expect.any(String), pending: { kind: 'pending', count: 7, atLeast: true, next: { label: '135', url: 'https://toonlivre.net/lendario-filho-mais-novo-da-casa-do-marques/135' } } })
      expect(library({ pendingChapters: 5 })).toEqual(['lendario-filho-mais-novo-da-casa-do-marques'])
    })

    it('marca como novos só os capítulos que chegaram depois da última lista', async () => {
      const { work } = addWork('obra', { chapter: '40' })
      site.replies.set('obra', range(1, 42))
      await fixture.services.chapters.runCheck()
      expect(tracking()[work.id].newChapters).toBe(0)
      await report(dispatcherFor(), { workId: work.id, pageUrl: 'https://toonlivre.net/obra/41', chapters: range(1, 45) })
      expect(tracking()[work.id]).toMatchObject({ newChapters: 3, pending: { count: 5 } })
    })

    it('recusa outra obra, outro site, a LycanToons e listas sem capítulos', async () => {
      const { work } = addWork('obra', { chapter: '10' })
      const lycan = addWork('lycan', { url: 'https://lycantoons.com/series/lycan' })
      const missing = crypto.randomUUID()
      const dispatcher = dispatcherFor()
      const code = async (params: { workId: string; pageUrl: string; chapters: string[] }) => ((await report(dispatcher, params)) as { error?: { code: string } }).error?.code
      expect(await code({ workId: work.id, pageUrl: 'https://toonlivre.net/outra-obra', chapters: ['11'] })).toBe('SOURCE_NOT_FOUND')
      expect(await code({ workId: work.id, pageUrl: 'https://example.com/obra', chapters: ['11'] })).toBe('VALIDATION_ERROR')
      expect(await code({ workId: lycan.work.id, pageUrl: 'https://lycantoons.com/series/lycan', chapters: ['11'] })).toBe('VALIDATION_ERROR')
      expect(await code({ workId: missing, pageUrl: 'https://toonlivre.net/obra', chapters: ['11'] })).toBe('WORK_NOT_FOUND')
      const empty = await dispatcher.dispatch({ protocolVersion: 1, kind: 'request', id: 'empty', method: 'chapters.report', params: { workId: work.id, pageUrl: 'https://toonlivre.net/obra', chapters: [] } })
      expect(empty).toMatchObject({ ok: false, error: { code: 'INVALID_PARAMS' } })
      expect(tracking()[work.id].checkedAt).toBeNull()
    })
  })

  it('preserva o último resultado e a data depois de uma falha', async () => {
    const { work } = addWork('obra', { chapter: '40' })
    site.replies.set('obra', range(41, 45))
    await fixture.services.chapters.runCheck()
    const before = tracking()[work.id]
    site.replies.set('obra', 503)
    await fixture.services.chapters.runCheck()

    const after = tracking()[work.id]
    expect(after).toMatchObject({ checkedAt: before.checkedAt, pending: before.pending, failure: { reason: 'site_error' } })
    expect(after.failure!.at > before.checkedAt!).toBe(true)
    expect(overview().failures).toEqual([{ workId: work.id, title: 'obra', sourceName: 'ToonLivre', reason: 'site_error', hasPrevious: true }])

    site.replies.set('obra', range(41, 47))
    await fixture.services.chapters.runCheck()
    expect(tracking()[work.id]).toMatchObject({ pending: { count: 7 }, failure: null })
  })

  it('distingue nunca verificada, em dia e falha sem resultado anterior', async () => {
    const upToDate = addWork('em-dia', { chapter: '45' }).work
    const failed = addWork('sumiu', { chapter: '45' }).work
    site.replies.set('em-dia', range(1, 45))
    await fixture.services.chapters.runCheck()
    const later = addWork('nova', { chapter: '1' }).work
    const chapters = tracking()
    expect(chapters[upToDate.id]).toMatchObject({ pending: { kind: 'up_to_date' }, failure: null })
    expect(chapters[failed.id]).toMatchObject({ pending: null, checkedAt: null, failure: { reason: 'not_found' } })
    expect(chapters[later.id]).toMatchObject({ pending: null, checkedAt: null, failure: null })
  })

  it('não mostra o resultado antigo quando o endereço da fonte muda', async () => {
    const { work, source } = addWork('antiga', { chapter: '1' })
    site.replies.set('antiga', range(1, 9))
    await fixture.services.chapters.runCheck()
    fixture.services.sources.updateSource({ id: source.id, seriesUrl: 'https://toonlivre.net/antiga/07' })
    expect(pendingOf(work.id)).toMatchObject({ count: 8 })
    fixture.services.sources.updateSource({ id: source.id, seriesUrl: 'https://toonlivre.net/outra' })
    expect(tracking()[work.id]).toMatchObject({ pending: null, checkedAt: null })
    await fixture.services.chapters.runCheck()
    expect(tracking()[work.id]).toMatchObject({ pending: null, failure: { reason: 'not_found' } })
  })

  it('descarta a resposta de uma fonte alterada ou excluída durante a consulta', async () => {
    const changed = addWork('alterada', { chapter: '1' })
    const removed = addWork('removida', { chapter: '1' })
    site.replies.set('alterada', range(1, 9)); site.replies.set('removida', range(1, 9))
    site.beforeReply = (slug) => {
      if (slug === 'alterada') fixture.services.sources.updateSource({ id: changed.source.id, seriesUrl: 'https://toonlivre.net/outra' })
      else fixture.db.prepare('DELETE FROM sources WHERE id = ?').run(removed.source.id)
    }
    await fixture.services.chapters.runCheck()
    expect(fixture.repositories.chapterChecks.listAll()).toEqual([])
    expect(fixture.services.chapters.getState()).toMatchObject({ done: 2 })
  })

  it('usa somente a fonte preferida e nunca soma nem troca de site', async () => {
    const { work, source } = addWork('obra', { chapter: '1', preferred: true })
    const other = fixture.services.sources.createSource({ workId: work.id, name: 'Outra', seriesUrl: 'https://toonlivre.net/obra-alternativa' })
    site.replies.set('obra', range(1, 3)); site.replies.set('obra-alternativa', range(1, 20))
    await fixture.services.chapters.runCheck()
    expect(site.requests).toEqual(['obra'])
    expect(tracking()[work.id]).toMatchObject({ sourceId: source.id, pending: { count: 2 } })

    fixture.services.sources.setPreferredSource({ sourceId: other.id })
    expect(tracking()[work.id]).toMatchObject({ sourceId: other.id, pending: null, checkedAt: null })
    fixture.services.sources.setPreferredSource({ sourceId: source.id })
    expect(tracking()[work.id]).toMatchObject({ sourceId: source.id, pending: { count: 2 } })
  })

  it('aproveita a única fonte compatível sem exigir que ela seja a preferida', async () => {
    const { work } = addWork('obra', { chapter: '1' })
    fixture.services.sources.createSource({ workId: work.id, name: 'Leitor', seriesUrl: 'https://reader.example/obra' })
    site.replies.set('obra', range(1, 3))
    await fixture.services.chapters.runCheck()
    expect(tracking()[work.id]).toMatchObject({ sourceName: 'ToonLivre', pending: { count: 2 } })
  })

  it('reconhece LycanToons sem enviar consultas e indica a alternativa compatível', async () => {
    const { work } = addWork('obra', { chapter: '1', url: 'https://lycantoons.com/series/obra/1' })
    expect(tracking()[work.id]).toMatchObject({ support: 'not_permitted', alternativeSourceName: null, pending: null })
    await fixture.services.chapters.runCheck()
    expect(site.requests).toEqual([])
    expect(fixture.services.chapters.getState()).toMatchObject({ total: 0 })
    expect(overview().notPermitted).toEqual([{ workId: work.id, title: 'obra', sourceName: 'LycanToons' }])

    const [lycan] = fixture.services.sources.listByWork({ workId: work.id })
    fixture.services.sources.setPreferredSource({ sourceId: lycan.id })
    fixture.services.sources.createSource({ workId: work.id, name: 'ToonLivre', seriesUrl: 'https://toonlivre.net/obra' })
    expect(tracking()[work.id]).toMatchObject({ support: 'not_permitted', alternativeSourceName: 'ToonLivre' })
  })

  it('mantém obras sem fonte compatível funcionando e ignora finalizadas e da Lixeira', async () => {
    const manual = addWork('manual', { chapter: '1', url: 'https://reader.example/manual' }).work
    addWork('finalizada', { chapter: '1', status: 'completed' })
    fixture.services.works.moveToTrash({ workId: addWork('lixeira', { chapter: '1' }).work.id })
    await fixture.services.chapters.runCheck()
    expect(site.requests).toEqual([])
    expect(fixture.services.library.getHome().continueReading.map(({ id }) => id)).toEqual([manual.id])
    expect(tracking()).toEqual({})
  })

  it('não inicia um segundo lote enquanto o primeiro está em andamento', async () => {
    addWork('obra', { chapter: '1' }); site.replies.set('obra', range(1, 3))
    let release: (() => void) | undefined
    site.beforeReply = () => new Promise<void>((resolve) => { release = resolve })
    expect(fixture.services.chapters.startCheck()).toMatchObject({ running: true, total: 1, done: 0 })
    expect(fixture.services.chapters.startCheck()).toMatchObject({ running: true, total: 1 })
    await fixture.services.chapters.runCheck()
    await expect.poll(() => release).toBeDefined()
    release!()
    await expect.poll(() => fixture.services.chapters.getState().running).toBe(false)
    expect(site.requests).toHaveLength(1)
  })

  it.each([
    ['offline', 'offline', 2], ['limite de consultas', 429, 2], ['demora repetida', 'timeout', 4]
  ] as const)('interrompe o site em caso de %s e informa todas as obras', async (_name, reply, maximum) => {
    for (let index = 0; index < 9; index += 1) { addWork(`obra-${index}`, { chapter: '1' }); site.replies.set(`obra-${index}`, reply) }
    await fixture.services.chapters.runCheck()
    expect(site.requests.length).toBeLessThanOrEqual(maximum)
    expect(overview().failures).toHaveLength(9)
  })

  it('abandona o lote sem tocar no banco quando o aplicativo fecha', async () => {
    addWork('obra', { chapter: '1' }); site.replies.set('obra', range(1, 3))
    site.beforeReply = () => { fixture.services.chapters.dispose(); fixture.db.close() }
    await fixture.services.chapters.runCheck()
    expect(fixture.services.chapters.getState().done).toBe(0)
  })

  it('funciona em uma biblioteca criada antes desta atualização e mantém o resultado ao reabrir', async () => {
    const root = mkdtempSync(join(tmpdir(), 'auri-chapters-'))
    cleanup.push(() => rmSync(root, { recursive: true, force: true }))
    const path = join(root, 'library.sqlite')
    const legacy = new Database(path)
    legacy.pragma('foreign_keys = ON')
    expect(new MigrationRunner(legacy, new TestLogger(), createMigrations(legacy).slice(0, 3)).run()).toBe(3)
    legacy.prepare(`INSERT INTO works (id, title, normalized_title, media_type, user_status, cover_type, last_read_chapter_number, last_read_chapter_label, created_at, updated_at)
      VALUES ('antiga', 'Antiga', 'antiga', 'manhwa', 'reading', 'none', 40, '40', '2026-08-01', '2026-08-01')`).run()
    legacy.prepare(`INSERT INTO sources (id, work_id, name, domain, series_url, status, created_at, updated_at)
      VALUES ('fonte', 'antiga', 'ToonLivre', 'toonlivre.net', 'https://toonlivre.net/antiga/01', 'active', '2026-08-01', '2026-08-01')`).run()
    legacy.close()

    fixture.db.close()
    fixture = createDomainFixture(path, site)
    expect(tracking().antiga).toMatchObject({ support: 'verifiable', pending: null, checkedAt: null })
    site.replies.set('antiga', range(1, 45))
    await fixture.services.chapters.runCheck()
    const saved = tracking().antiga
    fixture.db.close()

    fixture = createDomainFixture(path, site)
    expect(tracking().antiga).toEqual(saved)
    expect(saved.pending).toMatchObject({ count: 5 })
    expect(overview().checkedAt).toBe(saved.checkedAt)
    expect(site.requests).toHaveLength(1)
  })
})
