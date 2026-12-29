import type { HomeData, Work } from '@shared/contracts'
import type { HomePreferences } from '@shared/home-preferences'

export interface HomeSectionModel {
  key: string
  title: string
  works: Work[]
  viewAllPath?: string
  emptyTitle: string
  emptyDescription?: string
}

/** Ordem já exibida em cada seção; cartões não trocam de lugar enquanto a Home é usada. */
export type HomeOrder = Record<string, string[]>

export function keepHomeOrder(order: HomeOrder, data: HomeData): { order: HomeOrder; data: HomeData } {
  const next = { ...order }
  const keep = (key: string, works: Work[]) => {
    const known = order[key] ?? []
    const ids = [...known, ...works.map((work) => work.id).filter((id) => !known.includes(id))]
    next[key] = ids
    return [...works].sort((left, right) => ids.indexOf(left.id) - ids.indexOf(right.id))
  }
  return {
    data: {
      ...data,
      continueReading: keep('continueReading', data.continueReading),
      returned: keep('returned', data.returned),
      recent: keep('recent', data.recent),
      favorites: keep('favorites', data.favorites),
      recentlyAdded: keep('recentlyAdded', data.recentlyAdded),
      pinnedCollections: data.pinnedCollections.map((section) => ({ ...section, works: keep(section.collection.id, section.works) }))
    },
    order: next
  }
}

export function getVisibleHomeSections(data: HomeData, preferences: HomePreferences): HomeSectionModel[] {
  const builtIn: Record<string, HomeSectionModel> = {
    continueReading: { key: 'continueReading', title: 'Continuar lendo', works: data.continueReading, viewAllPath: '/library/status/reading', emptyTitle: 'Nada para continuar por enquanto.', emptyDescription: 'Quando você começar uma obra, ela aparecerá aqui.' },
    returned: { key: 'returned', title: 'Voltaram a ter capítulo', works: data.returned, viewAllPath: '/library/status/waiting', emptyTitle: '' },
    recent: { key: 'recent', title: 'Recentes', works: data.recent, emptyTitle: 'As obras que você abrir aparecerão aqui.' },
    favorites: { key: 'favorites', title: 'Favoritos', works: data.favorites, viewAllPath: '/library/favorites', emptyTitle: 'Nenhuma obra favorita para mostrar.' },
    recentlyAdded: { key: 'recentlyAdded', title: 'Adicionados recentemente', works: data.recentlyAdded, viewAllPath: '/library/sort/created_desc', emptyTitle: 'Nenhuma obra adicionada recentemente.' }
  }
  const pinned = new Map(data.pinnedCollections.map(({ collection, works }) => [collection.id, {
    key: collection.id,
    title: collection.name,
    works,
    viewAllPath: `/collections/${collection.id}`,
    emptyTitle: 'Esta coleção ainda está vazia.'
  }]))
  return preferences.sectionOrder.flatMap((id) => {
    if (id in preferences.enabledSections && !preferences.enabledSections[id as keyof typeof preferences.enabledSections]) return []
    const section = builtIn[id] ?? pinned.get(id)
    // Só faz sentido quando há novidade; vazia, ocuparia a Home sem dizer nada.
    return section && (section.key !== 'returned' || section.works.length) ? [section] : []
  })
}
