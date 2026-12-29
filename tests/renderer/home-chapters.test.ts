import { DEFAULT_HOME_PREFERENCES } from '@shared/home-preferences'
import { createElement, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { ChapterOverview, ChapterTracking } from '@shared/chapter-tracking'
import type { HomeData, Work } from '@shared/contracts'
import { ChapterTrackingContext, EMPTY_CHAPTER_OVERVIEW } from '@renderer/app/chapter-tracking'
import { parseRoute } from '@renderer/app/navigation'
import { HomeChapterBar } from '@renderer/components/chapters/HomeChapterBar'
import { WorkChapterStatus } from '@renderer/components/chapters/WorkChapterStatus'
import { HomeWorkCard } from '@renderer/components/home/HomeWorkCard'
import { FilterPanel, getActiveLibraryFilterCount } from '@renderer/components/library/FilterPanel'
import { WorkCard } from '@renderer/components/work/WorkCard'
import { WorkListRow } from '@renderer/components/work/WorkListRow'
import { chapterCountLabel, describeChapterTracking, groupChapterFailures } from '@renderer/lib/chapter-tracking'
import { findNearestHomeCard } from '@renderer/lib/home-position'
import { getVisibleHomeSections, keepHomeOrder } from '@renderer/lib/home-sections'

const now = new Date(2026, 7, 17, 12)
const yesterday = new Date(2026, 7, 16, 14, 32).toISOString()
const work = (id: string) => ({ id, title: id, mediaType: 'manhwa', userStatus: 'reading', coverType: 'none', lastReadChapter: { label: '35', number: 35 }, lastReadAt: null, favorite: false }) as unknown as Work
const works = (...ids: string[]) => ids.map(work)
const ids = (list: Work[]) => list.map(({ id }) => id)
const next = { label: '36', url: 'https://toonlivre.net/obra/36' }
const tracking = (patch: Partial<ChapterTracking> = {}): ChapterTracking => ({
  sourceId: 'fonte', sourceName: 'ToonLivre', support: 'verifiable', alternativeSourceName: null, checkedAt: yesterday,
  pending: { kind: 'pending', count: 7, atLeast: false, next }, failure: null, newChapters: 0, ...patch
})
const home = (patch: Partial<HomeData> = {}): HomeData => ({ continueReading: [], returned: [], reading: {}, recent: [], favorites: [], recentlyAdded: [], pinnedCollections: [], ...patch })
const handlers = { onOpen() {}, onFavorite() {}, onIncrement() {}, onTrash() {}, onContinue() {}, onReadNext() {}, onHide() {}, onChooseSource() {} }

function render(element: ReactElement, overview: Partial<ChapterOverview> = {}, state = null) {
  return renderToStaticMarkup(createElement(ChapterTrackingContext.Provider, {
    value: { overview: { ...EMPTY_CHAPTER_OVERVIEW, ...overview }, state, check() {}, acknowledge() {} }
  }, element))
}

describe('contagem curta de capítulos', () => {
  it('mostra a mesma contagem com destaque a partir de cinco e preserva o mínimo', () => {
    expect(chapterCountLabel(tracking())).toEqual({ text: '7 pra ler', tone: 'accumulated', stale: false })
    expect(chapterCountLabel(tracking({ pending: { kind: 'pending', count: 4, atLeast: true, next } }))).toEqual({ text: '4+ pra ler', tone: 'pending', stale: false })
  })

  it('distingue zero confirmado, nunca verificada, falha e fonte incompatível', () => {
    const failure = { reason: 'timeout' as const, at: now.toISOString() }
    expect(chapterCountLabel(tracking({ pending: { kind: 'up_to_date', unnumbered: 0 } }))?.text).toBe('em dia')
    expect(chapterCountLabel(tracking({ pending: null, checkedAt: null }))).toMatchObject({ text: 'não verificado', tone: 'muted' })
    expect(chapterCountLabel(tracking({ pending: null, checkedAt: null, failure }))).toMatchObject({ text: 'falhou', tone: 'warning' })
    expect(chapterCountLabel(tracking({ failure }))).toEqual({ text: '7 pra ler', tone: 'accumulated', stale: true })
    expect(chapterCountLabel(tracking({ pending: { kind: 'unknown' } }))).toBeNull()
    expect(chapterCountLabel(tracking({ support: 'not_permitted', pending: null, checkedAt: null }))).toBeNull()
    expect(describeChapterTracking(tracking({ failure }), now).detail)
      .toBe('ToonLivre · resultado de ontem, 14:32. A última tentativa falhou: o site demorou demais para responder')
  })
})

describe('aviso de capítulos novos', () => {
  it('a rota do aviso guarda as obras do clique e ignora identificadores inválidos', async () => {
    const { rememberChapterNotice, chapterNoticeWorkIds } = await import('@renderer/app/chapter-notices')
    const id = rememberChapterNotice(['a', 'b', 'c', 'a'])
    expect(parseRoute(`#/library/aviso/${id}`)).toEqual({ page: 'library', notice: id })
    expect(chapterNoticeWorkIds(id)).toEqual(['a', 'b', 'c'])
    expect(chapterNoticeWorkIds('desconhecido')).toBeNull()
    expect(parseRoute('#/library/aviso/../x')).toEqual({ page: 'library' })
    expect(getActiveLibraryFilterCount({ workIds: ['a'] })).toBe(1)
  })
})

describe('capítulos nas telas', () => {
  const overview = { tracking: { obra: tracking() } }

  it('compõe o cartão como “Cap. 35 · 7 pra ler” e mantém Ler do 36 na Home', () => {
    const html = render(createElement(HomeWorkCard, { work: work('obra'), showLastReadNote: false, ...handlers }), overview)
    expect(html).toMatch(/Cap\. 35<span class="chapter-count chapter-count--accumulated"[^>]*>7 pra ler/)
    expect(html).toContain('<span>Ler do 36</span>')
    expect(html).not.toMatch(/>ToonLivre ·/)
    expect(render(createElement(HomeWorkCard, { work: work('outra'), showLastReadNote: false, ...handlers }), overview)).toContain('<span>Continuar</span>')
  })

  it('marca capítulos novos na Home, na grade e na lista, e some quando não há novidade', () => {
    const fresh = { tracking: { obra: tracking({ newChapters: 2 }), uma: tracking({ newChapters: 1 }) } }
    expect(render(createElement(HomeWorkCard, { work: work('obra'), showLastReadNote: false, ...handlers }), fresh)).toMatch(/class="chapter-new chapter-new--cover"[^>]*>\+2 novos<\/span>/)
    expect(render(createElement(WorkCard, { work: work('uma'), ...handlers }), fresh)).toMatch(/class="chapter-new chapter-new--cover"[^>]*>novo</)
    expect(render(createElement(WorkListRow, { work: work('obra'), ...handlers }), fresh)).toContain('+2 novos')
    expect(render(createElement(HomeWorkCard, { work: work('obra'), showLastReadNote: false, ...handlers }), overview)).not.toContain('chapter-new')
  })

  it('mostra a mesma contagem na grade e na lista da Biblioteca, sem os botões da Home', () => {
    const grid = render(createElement(WorkCard, { work: work('obra'), ...handlers }), overview)
    expect(grid).toContain('>7 pra ler<')
    expect(grid).not.toContain('Ler do')
    expect(render(createElement(WorkListRow, { work: work('obra'), ...handlers }), overview)).toMatch(/work-list-row__chapters"><span class="chapter-count chapter-count--accumulated"[^>]*>7 pra ler/)
    expect(render(createElement(WorkCard, { work: work('obra'), ...handlers }), { tracking: { obra: tracking({ pending: null, checkedAt: null }) } })).not.toContain('chapter-count')
  })

  it('leva da Home às obras com 5+ e deixa as falhas recolhidas', () => {
    const failures = Array.from({ length: 5 }, (_, index) => ({ workId: `f${index}`, title: `Falha ${index}`, sourceName: 'ToonLivre', reason: 'not_found' as const, hasPrevious: index === 0 }))
    const html = render(createElement(HomeChapterBar), { accumulated: 34, checkedAt: yesterday, failures })
    expect(html).toContain('<span>Ver 34 obras com 5+ capítulos</span>')
    expect(html).toContain('aria-expanded="false"')
    expect(html).toMatch(/5 não verificadas/)
    expect(html).toMatch(/class="chapter-failures__panel" hidden=""/)
    expect(parseRoute('#/library/chapters/5')).toEqual({ page: 'library', pendingChapters: 5 })
    expect(parseRoute('#/library/chapters/9')).toEqual({ page: 'library' })
  })

  it('agrupa as falhas pelo que dá para fazer', () => {
    const failure = (workId: string, reason: ChapterOverview['failures'][number]['reason']) => ({ workId, title: workId, sourceName: 'ToonLivre', reason, hasPrevious: false })
    const failures = [failure('a', 'timeout'), failure('b', 'login_required'), failure('c', 'restricted'), failure('d', 'login_required'), failure('e', 'offline')]
    expect(groupChapterFailures(failures).map(({ id, works }) => [id, works.map((item) => item.workId)])).toEqual([['login', ['b', 'd']], ['restricted', ['c']], ['temporary', ['a', 'e']]])
    const html = render(createElement(HomeChapterBar), { checkedAt: yesterday, failures })
    expect(html).toContain('Exigem conta no site <span>2</span>')
    expect(html).toContain('Enviar capítulos ao Auri')
  })

  it('mostra as obras que voltaram só quando há alguma, com a ação de voltar a ler', () => {
    const titles = (data: HomeData) => getVisibleHomeSections(data, DEFAULT_HOME_PREFERENCES).map((section) => section.title)
    expect(titles(home())).not.toContain('Voltaram a ter capítulo')
    expect(titles(home({ returned: works('obra') })).slice(0, 2)).toEqual(['Continuar lendo', 'Voltaram a ter capítulo'])
    const html = render(createElement(HomeWorkCard, { work: work('obra'), showLastReadNote: false, ...handlers, onResumeReading() {} }), overview)
    expect(html).toContain('<span>Voltar a ler</span>')
    expect(html).toContain('<span>Ler do 36</span>')
    expect(html).not.toContain('<span>+1</span>')
  })

  it('detalha a situação e permite verificar só aquela obra', () => {
    const html = render(createElement(WorkChapterStatus, { work: work('obra'), busy: false, onReadNext() {} }), overview)
    expect(html).toContain('<strong>7 capítulos pra ler</strong>')
    expect(html).toContain('<span>Verificar esta obra</span>')
    expect(html).toContain('<span>Ler do 36</span>')
  })

  it('oferece Capítulos pra ler no painel de filtros', () => {
    const html = renderToStaticMarkup(createElement(FilterPanel, { id: 'filtros', query: { pendingChapters: 5 }, onChange() {}, onClose() {} }))
    expect(html).toContain('<legend>Capítulos pra ler</legend>')
    expect(html).toMatch(/aria-pressed="true">5 ou mais</)
    expect(html).toMatch(/aria-pressed="false">Qualquer quantidade</)
    expect(getActiveLibraryFilterCount({ pendingChapters: 5 })).toBe(1)
  })
})

describe('lista da Home', () => {
  it('não reordena cartões quando os dados são atualizados e acrescenta novidades ao final', () => {
    const first = keepHomeOrder({}, home({ continueReading: works('a', 'b', 'c') }))
    const second = keepHomeOrder(first.order, home({ continueReading: works('c', 'nova', 'a', 'b') }))
    expect(ids(second.data.continueReading)).toEqual(['a', 'b', 'c', 'nova'])
  })

  it('usa o vizinho mais próximo quando a obra de origem sai da lista', () => {
    const cards = (...list: string[]) => list.map((workId) => ({ section: 'continueReading', workId }))
    const target = { section: 'continueReading', workId: 'c', siblings: ['a', 'b', 'c', 'd', 'e'] }
    expect(findNearestHomeCard(target, cards('a', 'b', 'c', 'd'))?.workId).toBe('c')
    expect(findNearestHomeCard(target, cards('a', 'b', 'd', 'e'))?.workId).toBe('d')
    expect(findNearestHomeCard(target, cards('a', 'b'))?.workId).toBe('b')
    expect(findNearestHomeCard(target, [])).toBeUndefined()
  })
})
