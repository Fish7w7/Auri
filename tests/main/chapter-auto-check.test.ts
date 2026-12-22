import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FileChapterAlertStore, MemoryChapterAlertStore } from '@main/services/chapter-tracking/chapter-alert-store'
import { ChapterAutoCheckService, describeNewChapters } from '@main/services/chapter-tracking/chapter-auto-check'
import { ChapterTrackingService, type NewChapterSummary } from '@main/services/chapter-tracking/chapter-tracking-service'
import type { PageTransport, PageTransportResponse } from '@main/services/url-metadata/types'
import { appSettingsSchema } from '@shared/schemas/settings'
import { countNewChapters } from '@shared/chapter-tracking'
import type { AppSettings } from '@shared/contracts'
import { createDomainFixture } from '../fixtures/domain-fixture'
import { TestLogger } from '../fixtures/test-logger'

const HOUR = 3_600_000
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => from + index)

class Site implements PageTransport {
  readonly chapters = new Map<string, number[]>()
  requests = 0
  async request(url: string): Promise<PageTransportResponse> {
    this.requests += 1
    const slug = new URL(url).pathname.split('/').at(-1)!
    const list = this.chapters.get(slug)
    const body = list ? { id: slug, chapters: list.map((number) => ({ id: String(number), number })), totalChapters: list.length } : { error: 'x' }
    return { statusCode: list ? 200 : 404, headers: { 'content-type': 'application/json' }, body: Buffer.from(JSON.stringify(body)) }
  }
}

describe('verificação automática de capítulos', () => {
  let site: Site
  let fixture: ReturnType<typeof createDomainFixture>
  let alerts: MemoryChapterAlertStore
  let chapters: ChapterTrackingService
  let settings: AppSettings
  let now: number
  let online: boolean
  let notified: NewChapterSummary[][]
  const listeners = new Set<(settings: AppSettings) => void>()
  let auto: ChapterAutoCheckService

  beforeEach(() => {
    site = new Site()
    fixture = createDomainFixture(':memory:', site)
    alerts = new MemoryChapterAlertStore()
    chapters = new ChapterTrackingService(
      fixture.repositories.works, fixture.repositories.sources, fixture.repositories.chapterChecks, site, new TestLogger(),
      { alerts, requestIntervalMs: 0 }
    )
    settings = appSettingsSchema.parse({})
    now = Date.parse('2026-12-21T09:00:00.000Z')
    online = true
    notified = []
    auto = new ChapterAutoCheckService(chapters, {
      getSettings: () => settings,
      onDidChange: (listener) => { listeners.add(listener); return () => listeners.delete(listener) }
    }, alerts, new TestLogger(), { isOnline: () => online, notify: (works) => notified.push(works), now: () => now, startDelayMs: 60_000, tickMs: 60_000 })
  })
  afterEach(() => { auto.dispose(); chapters.dispose(); listeners.clear(); vi.useRealTimers(); if (fixture.db.open) fixture.db.close() })

  function addWork(slug: string, chapter: string) {
    const work = fixture.services.works.createWork({ title: slug, mediaType: 'manhwa', userStatus: 'reading', chapter })
    fixture.services.sources.createSource({ workId: work.id, seriesUrl: `https://toonlivre.net/${slug}` })
    return work
  }
  const newOf = (workId: string) => chapters.overview().tracking[workId]?.newChapters
  const changeSettings = (patch: Partial<AppSettings>) => { settings = { ...settings, ...patch }; for (const listener of listeners) listener(settings) }

  it('vem ligada, uma vez por dia e com aviso', () => {
    expect(settings).toMatchObject({ chapterAutoCheck: true, chapterAutoCheckInterval: '24h', chapterNotifications: true })
  })

  it('a primeira verificação não marca a biblioteca inteira como nova; a seguinte avisa só o que chegou', async () => {
    const nano = addWork('nanotecnologia-marcial', '335')
    const casa = addWork('casa-da-masmorra', '57')
    site.chapters.set('nanotecnologia-marcial', range(1, 343))
    site.chapters.set('casa-da-masmorra', range(1, 70))

    await auto.tick()
    expect(site.requests).toBe(2)
    expect(newOf(nano.id)).toBe(0)
    expect(chapters.overview().tracking[nano.id]?.pending).toMatchObject({ kind: 'pending', count: 8 })
    expect(notified).toEqual([])

    // Antes do intervalo, nada é consultado de novo.
    now += 23 * HOUR
    await auto.tick()
    expect(site.requests).toBe(2)

    site.chapters.set('nanotecnologia-marcial', range(1, 345))
    now += HOUR
    await auto.tick()
    expect(site.requests).toBe(4)
    expect(newOf(nano.id)).toBe(2)
    expect(newOf(casa.id)).toBe(0)
    expect(chapters.overview().withNew).toBe(1)
    expect(notified).toEqual([[{ workId: nano.id, title: 'nanotecnologia-marcial', newChapters: 2 }]])
    expect(chapters.overview().automaticCheckAt).toBe(new Date(now).toISOString())

    // Abrir a obra tira o selo; a próxima rodada sem novidade não avisa de novo.
    chapters.acknowledge({ workId: nano.id })
    expect(newOf(nano.id)).toBe(0)
    expect(chapters.overview().tracking[nano.id]?.pending).toMatchObject({ kind: 'pending', count: 10 })
    now += 24 * HOUR
    await auto.tick()
    expect(notified).toHaveLength(1)
  })

  it('uma obra que já existia antes do recurso: o que a verificação traz de diferente conta como novo', async () => {
    const work = addWork('provacao', '150')
    site.chapters.set('provacao', range(1, 155))
    // Verificação feita pela 1.16, antes de existir o registro do que foi visto.
    await new ChapterTrackingService(fixture.repositories.works, fixture.repositories.sources, fixture.repositories.chapterChecks, site, new TestLogger(), { requestIntervalMs: 0 }).runCheck()
    site.chapters.set('provacao', range(1, 157))
    await auto.tick()
    expect(newOf(work.id)).toBe(2)
  })

  it('capítulos já lidos deixam de ser novos sem precisar abrir a obra', async () => {
    const work = addWork('provacao', '150')
    site.chapters.set('provacao', range(1, 152))
    await auto.tick()
    site.chapters.set('provacao', range(1, 156))
    now += 24 * HOUR
    await auto.tick()
    expect(newOf(work.id)).toBe(4)
    fixture.services.progress.updateProgress({ workId: work.id, chapterLabel: '154' })
    expect(newOf(work.id)).toBe(2)
  })

  it('respeita desligar, o intervalo escolhido, o aviso desligado e a falta de conexão', async () => {
    addWork('provacao', '150')
    site.chapters.set('provacao', range(1, 152))
    settings = { ...settings, chapterAutoCheck: false }
    await auto.tick()
    expect(site.requests).toBe(0)

    settings = { ...settings, chapterAutoCheck: true }
    online = false
    await auto.tick()
    expect(site.requests).toBe(0)
    // Sem conexão não gasta a rodada: volta a tentar assim que houver rede.
    expect(chapters.overview().automaticCheckAt).toBeNull()

    online = true
    await auto.tick()
    expect(site.requests).toBe(1)

    settings = { ...settings, chapterAutoCheckInterval: '6h', chapterNotifications: false }
    site.chapters.set('provacao', range(1, 160))
    now += 6 * HOUR
    await auto.tick()
    expect(site.requests).toBe(2)
    expect(notified).toEqual([])
  })

  it('verificar todas manualmente conta como a rodada; verificar uma obra não', async () => {
    const work = addWork('provacao', '150')
    site.chapters.set('provacao', range(1, 152))
    auto.start()
    await chapters.runCheck(work.id)
    expect(chapters.overview().automaticCheckAt).toBeNull()
    await chapters.runCheck()
    expect(chapters.overview().automaticCheckAt).toBe(new Date(now).toISOString())
    await auto.tick()
    expect(site.requests).toBe(2)
  })

  it('espera a inicialização antes da primeira rodada e reage ao ligar a opção', async () => {
    vi.useFakeTimers()
    addWork('provacao', '150')
    site.chapters.set('provacao', range(1, 152))
    settings = { ...settings, chapterAutoCheck: false }
    auto.start()
    await vi.advanceTimersByTimeAsync(59_000)
    expect(site.requests).toBe(0)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(site.requests).toBe(0)
    changeSettings({ chapterAutoCheck: true })
    await vi.advanceTimersByTimeAsync(10)
    expect(site.requests).toBe(1)
  })

  it('nunca executa duas rodadas ao mesmo tempo', async () => {
    addWork('provacao', '150')
    site.chapters.set('provacao', range(1, 152))
    await Promise.all([auto.tick(), auto.tick(), auto.tick()])
    expect(site.requests).toBe(1)
  })

  it('o estado sobrevive a reiniciar o app e um arquivo corrompido recomeça do zero', () => {
    const directory = mkdtempSync(join(tmpdir(), 'auri-alerts-'))
    try {
      const path = join(directory, 'chapter-alerts.json')
      const first = new FileChapterAlertStore(path, new TestLogger())
      first.markSeen('fonte', 343)
      first.setLastAutomaticCheckAt('2026-12-21T09:00:00.000Z')
      const reopened = new FileChapterAlertStore(path, new TestLogger())
      expect(reopened.seen('fonte')).toBe(343)
      expect(reopened.lastAutomaticCheckAt()).toBe('2026-12-21T09:00:00.000Z')
      expect(JSON.parse(readFileSync(path, 'utf8'))).toMatchObject({ version: 1 })
      writeFileSync(path, '{corrompido')
      const broken = new FileChapterAlertStore(path, new TestLogger())
      expect(broken.seen('fonte')).toBeUndefined()
      expect(broken.lastAutomaticCheckAt()).toBeNull()
    } finally { rmSync(directory, { recursive: true, force: true }) }
  })

  it('conta capítulos novos acima do visto e do lido, ignorando repetidos e sem número', () => {
    const chapters = [...range(1, 12).map((number) => ({ label: String(number), number, url: 'x' })), { label: '12', number: 12, url: 'y' }, { label: 'Extra', number: null, url: 'z' }]
    expect(countNewChapters({ label: '8', number: 8 }, chapters, 10)).toBe(2)
    expect(countNewChapters({ label: '11', number: 11 }, chapters, 9)).toBe(1)
    expect(countNewChapters(null, chapters, 10)).toBe(2)
    expect(countNewChapters({ label: '8', number: 8 }, chapters, undefined)).toBe(0)
  })

  it('a Biblioteca do aviso mostra exatamente as obras avisadas, mesmo depois de vistas', async () => {
    const notified = ['nanotecnologia-marcial', 'casa-da-masmorra', 'provacao'].map((slug) => addWork(slug, '10'))
    const others = ['a-espada-do-imperador', 'o-melhor-instrutor'].map((slug) => addWork(slug, '10'))
    for (const slug of ['nanotecnologia-marcial', 'casa-da-masmorra', 'provacao', 'a-espada-do-imperador', 'o-melhor-instrutor']) site.chapters.set(slug, range(1, 20))
    await chapters.runCheck()
    const workIds = notified.map((work) => work.id)
    const titles = (query: Record<string, unknown>) => fixture.services.library.queryWorks(query).map((work) => work.title).sort()
    expect(titles({ pendingChapters: 1 })).toHaveLength(5)
    expect(titles({ workIds })).toEqual(['casa-da-masmorra', 'nanotecnologia-marcial', 'provacao'])
    expect(titles({ workIds, sort: 'pending_desc' })).toEqual(['casa-da-masmorra', 'nanotecnologia-marcial', 'provacao'])
    expect(fixture.services.library.searchWorks({ query: 'casa', workIds }).map((work) => work.title)).toEqual(['casa-da-masmorra'])
    for (const work of notified) chapters.acknowledge({ workId: work.id })
    expect(titles({ workIds })).toHaveLength(3)
    expect(titles({})).toHaveLength(notified.length + others.length)
  })

  it('o texto do aviso nomeia até três obras', () => {
    const work = (title: string, newChapters: number) => ({ workId: title, title, newChapters })
    expect(describeNewChapters([work('Nano Machine', 1)])).toEqual({ title: 'Capítulo novo no Auri', body: 'Nano Machine (+1)' })
    expect(describeNewChapters([work('Nano Machine', 2)]).title).toBe('Capítulos novos no Auri')
    expect(describeNewChapters([work('A', 3), work('B', 2), work('C', 1), work('D', 1), work('E', 1)])).toEqual({
      title: '5 obras com capítulos novos', body: 'A (+3), B (+2), C (+1) e mais 2 obras'
    })
  })
})
