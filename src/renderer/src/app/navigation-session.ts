import type { LibraryQuery } from '@shared/contracts'
import type { HomePosition } from '../lib/home-position'
import type { HomeOrder } from '../lib/home-sections'

export type WorkNavigationOrigin = 'home' | 'library' | 'statistics' | 'direct'

export interface LibraryNavigationContext extends LibraryNavigationSnapshot {
  id: number
  workId: string
}

export interface LibraryNavigationSnapshot {
  path: string
  search: string
  query: LibraryQuery
  scrollTop: number
  sourceDomain?: string | null
  sourceList?: { domainsShown: number; sourcesShown: number; focusId?: string }
}

export interface HomeNavigationSnapshot {
  order: HomeOrder
  position: HomePosition
}

interface WorkNavigation {
  workId: string
  origin: WorkNavigationOrigin
  libraryContextId?: number
}

export interface WorkReturnTarget {
  path: string
  label: 'Home' | 'Biblioteca' | 'Estatísticas'
  libraryContextId?: number
}

let sequence = 0
let libraryContext: LibraryNavigationContext | null = null
let workNavigation: WorkNavigation | null = null
/** Última origem de cada obra, para quando o histórico do Chromium leva de volta a ela. */
const visitedWorks = new Map<string, WorkNavigation>()
let pendingLibraryContextId: number | null = null
let activeLibrarySnapshot: LibraryNavigationSnapshot | null = null
let homeSnapshot: HomeNavigationSnapshot | null = null
let homeReturnPending = false
/** Rotas abertas pelo Auri cujo `hashchange` ainda não chegou. */
let expectedRoutes: string[] = []

function cloneQuery(query: LibraryQuery): LibraryQuery {
  return {
    ...query,
    userStatuses: query.userStatuses ? [...query.userStatuses] : undefined,
    mediaTypes: query.mediaTypes ? [...query.mediaTypes] : undefined,
    publicationStatuses: query.publicationStatuses ? [...query.publicationStatuses] : undefined,
    collectionIds: query.collectionIds ? [...query.collectionIds] : undefined
  }
}

function cloneContext(context: LibraryNavigationContext): LibraryNavigationContext {
  return { ...cloneSnapshot(context), id: context.id, workId: context.workId }
}

function cloneSnapshot(snapshot: LibraryNavigationSnapshot): LibraryNavigationSnapshot {
  return snapshot.sourceList
    ? { ...snapshot, query: cloneQuery(snapshot.query), sourceList: { ...snapshot.sourceList } }
    : { ...snapshot, query: cloneQuery(snapshot.query) }
}

export function registerWorkNavigation(workId: string, origin: WorkNavigationOrigin, snapshot?: LibraryNavigationSnapshot): void {
  clearNavigationIntent()
  if (origin === 'library' && snapshot) {
    libraryContext = {
      ...cloneSnapshot(snapshot),
      id: ++sequence,
      workId
    }
    workNavigation = { workId, origin, libraryContextId: libraryContext.id }
  } else workNavigation = { workId, origin }
  visitedWorks.set(workId, workNavigation)
}

export function expectRouteChange(path: string): void {
  expectedRoutes.push(path)
}

export function consumeExpectedRoute(path: string): boolean {
  const index = expectedRoutes.indexOf(path)
  expectedRoutes = expectedRoutes.slice(index + 1)
  return index >= 0
}

/**
 * Voltar ou avançar pelo histórico (botão lateral do mouse, Alt+Esquerda) não passa pelas funções
 * de navegação do Auri. Aqui esse caminho recupera o mesmo contexto do botão Voltar da interface.
 */
export function resumeNavigationFromHistory(from: string, to: string): void {
  clearNavigationIntent()
  const workId = to.match(/^\/work\/([^/]+)$/)?.[1]
  if (workId) workNavigation = visitedWorks.get(workId) ?? null
  else if (to === '/') homeReturnPending = true
  else if (libraryContext?.path === to && from === `/work/${libraryContext.workId}`) pendingLibraryContextId = libraryContext.id
}

export function getWorkReturnTarget(workId: string): WorkReturnTarget {
  const context = libraryContext
  if (workNavigation?.workId === workId && workNavigation.origin === 'home') {
    return { path: '/', label: 'Home' }
  }
  if (workNavigation?.workId === workId && workNavigation.origin === 'statistics') {
    return { path: '/statistics', label: 'Estatísticas' }
  }
  if (workNavigation?.workId === workId && workNavigation.origin === 'library' && context && context.id === workNavigation.libraryContextId) {
    return { path: context.path, label: 'Biblioteca', libraryContextId: context.id }
  }
  return { path: '/library', label: 'Biblioteca' }
}

export function finishWorkNavigation(workId: string): WorkReturnTarget {
  const target = getWorkReturnTarget(workId)
  workNavigation = null
  return target
}

export function armLibraryContextReturn(contextId: number): void {
  pendingLibraryContextId = contextId
}

export function peekLibraryNavigationContext(path: string): LibraryNavigationContext | null {
  if (!libraryContext || pendingLibraryContextId !== libraryContext.id || libraryContext.path !== path) return null
  return cloneContext(libraryContext)
}

export function acknowledgeLibraryNavigationContext(contextId: number): void {
  if (pendingLibraryContextId === contextId) pendingLibraryContextId = null
}

export function saveHomeNavigationSnapshot(snapshot: HomeNavigationSnapshot): void {
  homeSnapshot = snapshot
}

export function armHomeReturn(): void {
  homeReturnPending = true
}

export function peekHomeNavigationSnapshot(): HomeNavigationSnapshot | null {
  return homeReturnPending ? homeSnapshot : null
}

export function acknowledgeHomeNavigationSnapshot(): void {
  homeReturnPending = false
}

export function clearNavigationIntent(): void {
  workNavigation = null
  homeReturnPending = false
  pendingLibraryContextId = null
}

export function setActiveLibraryNavigationSnapshot(snapshot: LibraryNavigationSnapshot): void {
  activeLibrarySnapshot = cloneSnapshot(snapshot)
}

export function getActiveLibraryNavigationSnapshot(): LibraryNavigationSnapshot | null {
  return activeLibrarySnapshot ? cloneSnapshot(activeLibrarySnapshot) : null
}

export function clearActiveLibraryNavigationSnapshot(): void {
  activeLibrarySnapshot = null
}

export function resetNavigationSession(): void {
  sequence = 0
  libraryContext = null
  activeLibrarySnapshot = null
  homeSnapshot = null
  visitedWorks.clear()
  expectedRoutes = []
  clearNavigationIntent()
}
