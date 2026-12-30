import { isSettingsSection, type SettingsSection } from '../components/settings/settings-index'
import { useEffect, useState } from 'react'
import type { LibrarySort, UserStatus } from '@shared/contracts'
import type { LibraryNavigationSnapshot, WorkNavigationOrigin } from './navigation-session'
import {
  armHomeReturn,
  armLibraryContextReturn,
  clearNavigationIntent,
  consumeExpectedRoute,
  expectRouteChange,
  finishWorkNavigation,
  registerWorkNavigation,
  resumeNavigationFromHistory
} from './navigation-session'

export type AppRoute =
  | { page: 'home' }
  | { page: 'library'; status?: UserStatus; favorite?: boolean; sort?: LibrarySort; pendingChapters?: 1 | 5; notice?: string; view?: 'sources' }
  | { page: 'trash' }
  | { page: 'statistics' }
  | { page: 'retrospective'; year: number }
  | { page: 'settings'; section?: SettingsSection }
  | { page: 'collections'; id?: string }
  | { page: 'work'; id: string }

export function parseRoute(hash = window.location.hash): AppRoute {
  const path = hash.replace(/^#\/?/, '').split('/').filter(Boolean)
  if (path[0] === 'library') {
    if (path[1] === 'sources') return { page: 'library', view: 'sources' }
    if (path[1] === 'status' && path[2]) return { page: 'library', status: path[2] as UserStatus }
    if (path[1] === 'favorites') return { page: 'library', favorite: true }
    if (path[1] === 'sort' && path[2]) return { page: 'library', sort: path[2] as LibrarySort }
    if (path[1] === 'aviso' && path[2] && /^[a-z0-9]{1,40}$/.test(path[2])) return { page: 'library', notice: path[2] }
    if (path[1] === 'chapters' && (path[2] === '1' || path[2] === '5')) return { page: 'library', pendingChapters: Number(path[2]) as 1 | 5 }
    return { page: 'library' }
  }
  if (path[0] === 'trash') return { page: 'trash' }
  if (path[0] === 'statistics') return { page: 'statistics' }
  if (path[0] === 'retrospective' && /^2\d{3}$/.test(path[1] ?? '')) return { page: 'retrospective', year: Number(path[1]) }
  if (path[0] === 'settings') {
    return { page: 'settings', section: isSettingsSection(path[1]) ? path[1] : undefined }
  }
  if (path[0] === 'collections') return { page: 'collections', id: path[1] }
  if (path[0] === 'work' && path[1]) return { page: 'work', id: path[1] }
  return { page: 'home' }
}

function changeRoute(path: string): void {
  // Repetir o endereço atual não dispara `hashchange`.
  if (window.location.hash !== `#${path}`) expectRouteChange(path)
  window.location.hash = path
}

export function handleRouteChange({ oldURL, newURL }: Pick<HashChangeEvent, 'oldURL' | 'newURL'>): void {
  const path = currentNavigationPath(new URL(newURL).hash)
  if (!consumeExpectedRoute(path)) resumeNavigationFromHistory(currentNavigationPath(new URL(oldURL).hash), path)
}

export function navigate(path: string): void {
  const workId = path.match(/^\/work\/([^/]+)$/)?.[1]
  if (workId) registerWorkNavigation(workId, 'direct')
  else clearNavigationIntent()
  changeRoute(path)
}

export function navigateToWork(workId: string, origin: WorkNavigationOrigin, snapshot?: LibraryNavigationSnapshot): void {
  registerWorkNavigation(workId, origin, snapshot)
  changeRoute(`/work/${workId}`)
}

export function navigateFromWork(workId: string): void {
  const target = finishWorkNavigation(workId)
  clearNavigationIntent()
  changeRoute(target.path)
  if (target.path === '/') armHomeReturn()
  if (target.libraryContextId !== undefined) armLibraryContextReturn(target.libraryContextId)
}

/** Volta pelo histórico, que devolve a Home e Estatísticas como estavam. */
export function navigateBack(): void {
  if (window.history.length > 1) window.history.back()
  else navigate('/')
}

export function currentNavigationPath(hash = window.location.hash): string {
  const path = hash.replace(/^#/, '')
  return path.startsWith('/') ? path : `/${path}`
}

export function useRoute(): AppRoute {
  const [route, setRoute] = useState(() => parseRoute())
  useEffect(() => {
    const update = (event: HashChangeEvent) => {
      handleRouteChange(event)
      setRoute(parseRoute())
    }
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])
  return route
}
