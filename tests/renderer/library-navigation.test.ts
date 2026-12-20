import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { currentNavigationPath, handleRouteChange, navigate, navigateFromWork, navigateToWork } from '@renderer/app/navigation'
import {
  acknowledgeHomeNavigationSnapshot,
  acknowledgeLibraryNavigationContext,
  armLibraryContextReturn,
  finishWorkNavigation,
  getActiveLibraryNavigationSnapshot,
  getWorkReturnTarget,
  peekHomeNavigationSnapshot,
  peekLibraryNavigationContext,
  registerWorkNavigation,
  resetNavigationSession,
  saveHomeNavigationSnapshot,
  setActiveLibraryNavigationSnapshot
} from '@renderer/app/navigation-session'
import { clampLibraryScrollTop, restoreLibraryScroll } from '@renderer/components/library/VirtualLibrary'

describe('contexto de navegação da Biblioteca', () => {
  beforeEach(() => resetNavigationSession())

  it('restaura pesquisa, filtros, ordenação, caminho e scroll somente no retorno da obra', () => {
    registerWorkNavigation('work-1', 'library', {
      path: '/library/status/reading',
      search: 'nano',
      query: {
        userStatuses: ['reading'],
        mediaTypes: ['manga'],
        publicationStatuses: ['ongoing'],
        favorite: true,
        hasProgress: true,
        sort: 'title_asc'
      },
      scrollTop: 742
    })

    expect(peekLibraryNavigationContext('/library/status/reading')).toBeNull()
    const target = finishWorkNavigation('work-1')
    expect(target).toEqual({ path: '/library/status/reading', label: 'Biblioteca', libraryContextId: 1 })
    armLibraryContextReturn(target.libraryContextId!)

    const restored = peekLibraryNavigationContext(target.path)
    expect(restored).toMatchObject({
      path: '/library/status/reading',
      search: 'nano',
      query: {
        userStatuses: ['reading'],
        mediaTypes: ['manga'],
        publicationStatuses: ['ongoing'],
        favorite: true,
        hasProgress: true,
        sort: 'title_asc'
      },
      scrollTop: 742
    })
    expect(restored).not.toHaveProperty('selection')

    acknowledgeLibraryNavigationContext(restored!.id)
    expect(peekLibraryNavigationContext(target.path)).toBeNull()
  })

  it('mantém Home prioritária e não reutiliza um contexto antigo da Biblioteca', () => {
    registerWorkNavigation('work-library', 'library', {
      path: '/library', search: 'antiga', query: { favorite: true }, scrollTop: 400
    })
    registerWorkNavigation('work-home', 'home')

    expect(getWorkReturnTarget('work-home')).toEqual({ path: '/', label: 'Home' })
    expect(finishWorkNavigation('work-home')).toEqual({ path: '/', label: 'Home' })
    expect(peekLibraryNavigationContext('/library')).toBeNull()
  })

  it('usa a Biblioteca atual como fallback para abertura direta ou origem incompatível', () => {
    registerWorkNavigation('work-direct', 'direct')
    expect(getWorkReturnTarget('work-direct')).toEqual({ path: '/library', label: 'Biblioteca' })
    expect(getWorkReturnTarget('outro-work')).toEqual({ path: '/library', label: 'Biblioteca' })
  })

  it('expõe snapshot defensivo para o Ctrl+K preservar a Biblioteca atual', () => {
    setActiveLibraryNavigationSnapshot({ path: '/library', search: 'nano', query: { favorite: true, sort: 'title_asc' }, scrollTop: 380 })
    const snapshot = getActiveLibraryNavigationSnapshot()!
    expect(snapshot).toEqual({ path: '/library', search: 'nano', query: { favorite: true, sort: 'title_asc' }, scrollTop: 380 })
    snapshot.query.favorite = false
    expect(getActiveLibraryNavigationSnapshot()?.query.favorite).toBe(true)
  })
})

describe('retorno pelas rotas do aplicativo', () => {
  beforeEach(() => {
    resetNavigationSession()
    vi.stubGlobal('window', { location: { hash: '#/library' } })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('retorna à coleção com a mesma consulta e não compartilha arrays mutáveis', () => {
    const query = { userStatuses: ['reading' as const], sort: 'chapter_desc' as const }
    navigateToWork('work-1', 'library', { path: '/collections/collection-1', search: 'nano', query, scrollTop: 900 })
    query.userStatuses.splice(0)
    navigateFromWork('work-1')
    expect(currentNavigationPath()).toBe('/collections/collection-1')
    const restored = peekLibraryNavigationContext(currentNavigationPath())!
    expect(restored.query.userStatuses).toEqual(['reading'])
    expect(restored.scrollTop).toBe(900)
    restored.query.userStatuses?.splice(0)
    expect(peekLibraryNavigationContext(currentNavigationPath())?.query.userStatuses).toEqual(['reading'])
  })

  it('descarta o retorno pendente ao fazer uma nova navegação pela sidebar', () => {
    navigateToWork('work-1', 'library', { path: '/library', search: 'nano', query: {}, scrollTop: 900 })
    navigateFromWork('work-1')
    navigate('/library')
    expect(peekLibraryNavigationContext('/library')).toBeNull()
  })

  it('distingue o retorno da Home de uma abertura direta ou externa da mesma obra', () => {
    navigateToWork('work-1', 'home')
    navigateFromWork('work-1')
    expect(currentNavigationPath()).toBe('/')
    navigateToWork('work-1', 'home')
    navigate('/work/work-1')
    expect(getWorkReturnTarget('work-1')).toEqual({ path: '/library', label: 'Biblioteca' })
    navigateFromWork('work-1')
    expect(currentNavigationPath()).toBe('/library')
    expect(peekLibraryNavigationContext('/library')).toBeNull()
  })
})

describe('retorno pelo histórico do Chromium (botão lateral do mouse)', () => {
  /** Reproduz `location.hash`: uma entrada por mudança e `hashchange` entregue depois. */
  class BrowserHistory {
    private entries = ['']
    private index = 0
    private events: Array<{ oldURL: string; newURL: string }> = []
    readonly location: { hash: string }
    constructor() {
      const history = this
      this.location = {
        get hash() { return history.entries[history.index] },
        set hash(path: string) {
          const hash = path.startsWith('#') ? path : `#${path}`
          if (hash !== history.entries[history.index]) history.go(() => { history.entries = [...history.entries.slice(0, history.index + 1), hash]; history.index += 1 })
        }
      }
    }
    private go(move: () => void) {
      const oldURL = `file:///index.html${this.location.hash}`
      move()
      this.events.push({ oldURL, newURL: `file:///index.html${this.location.hash}` })
    }
    back() { this.go(() => { this.index -= 1 }) }
    flush() { for (const event of this.events.splice(0)) handleRouteChange(event) }
  }

  const homeSnapshot = {
    order: { continueReading: ['work-1', 'work-2'] },
    position: { scrollTop: 900, anchor: { section: 'continueReading', workId: 'work-1', offset: 120, siblings: ['work-1', 'work-2'] }, focused: null }
  }
  let browser: BrowserHistory

  beforeEach(() => {
    resetNavigationSession()
    browser = new BrowserHistory()
    vi.stubGlobal('window', { location: browser.location })
  })
  afterEach(() => vi.unstubAllGlobals())

  function openFromHome() {
    navigateToWork('work-1', 'home')
    browser.flush()
    saveHomeNavigationSnapshot(homeSnapshot)
    expect(peekHomeNavigationSnapshot()).toBeNull()
  }

  it.each([
    ['botão da interface', () => navigateFromWork('work-1')],
    ['botão lateral', () => browser.back()]
  ])('recupera filtro, ordem e posição da Home pelo %s', (_name, goBack) => {
    openFromHome()
    goBack()
    browser.flush()
    expect(currentNavigationPath()).toBe('/')
    expect(peekHomeNavigationSnapshot()).toEqual(homeSnapshot)
    acknowledgeHomeNavigationSnapshot()
    expect(peekHomeNavigationSnapshot()).toBeNull()
  })

  it('abre a Home no topo quando ela é escolhida na barra lateral', () => {
    openFromHome()
    navigate('/')
    browser.flush()
    expect(peekHomeNavigationSnapshot()).toBeNull()
  })

  it('recupera a Biblioteca e continua descartando o contexto em navegações novas', () => {
    const snapshot = { path: '/library', search: 'nano', query: {}, scrollTop: 900 }
    navigate('/library'); browser.flush()
    navigateToWork('work-1', 'library', snapshot); browser.flush()
    browser.back(); browser.flush()
    expect(peekLibraryNavigationContext('/library')).toMatchObject(snapshot)
    navigate('/statistics'); browser.flush()
    browser.back(); browser.flush()
    expect(peekLibraryNavigationContext('/library')).toBeNull()
  })

  it('ao voltar para uma obra, mantém o destino do botão Voltar dela', () => {
    openFromHome()
    navigate('/settings'); browser.flush()
    browser.back(); browser.flush()
    expect(getWorkReturnTarget('work-1')).toEqual({ path: '/', label: 'Home' })
    navigateFromWork('work-1'); browser.flush()
    expect(peekHomeNavigationSnapshot()).toEqual(homeSnapshot)
  })

  it('não confunde navegações seguidas do Auri com o histórico', () => {
    openFromHome()
    navigate('/library'); navigate('/library'); navigate('/')
    browser.flush()
    expect(peekHomeNavigationSnapshot()).toBeNull()
    navigateToWork('work-1', 'home'); browser.flush()
    browser.back(); browser.flush()
    expect(peekHomeNavigationSnapshot()).toEqual(homeSnapshot)
  })
})

describe('scroll da Biblioteca', () => {
  it('consome a restauração uma vez, mesmo quando o viewport é recriado', () => {
    const pending = { current: 742 as number | undefined }
    const firstViewport = { scrollTop: 0, scrollHeight: 1600, clientHeight: 600 }
    expect(restoreLibraryScroll(pending, firstViewport)).toBe(742)
    expect(firstViewport.scrollTop).toBe(742)
    const nextViewport = { scrollTop: 0, scrollHeight: 1600, clientHeight: 600 }
    expect(restoreLibraryScroll(pending, nextViewport)).toBeUndefined()
    expect(nextViewport.scrollTop).toBe(0)
  })

  it('não move a lista quando a restauração foi cancelada por interação ou resultado vazio', () => {
    const pending = { current: undefined }
    const viewport = { scrollTop: 150, scrollHeight: 1600, clientHeight: 600 }
    expect(restoreLibraryScroll(pending, viewport)).toBeUndefined()
    expect(viewport.scrollTop).toBe(150)
  })

  it('preserva posições válidas e limita posições que não existem mais', () => {
    expect(clampLibraryScrollTop(480, 1600, 600)).toBe(480)
    expect(clampLibraryScrollTop(1400, 1600, 600)).toBe(1000)
    expect(clampLibraryScrollTop(-20, 1600, 600)).toBe(0)
    expect(clampLibraryScrollTop(200, 400, 600)).toBe(0)
  })
})
