export interface HomeCardRef {
  section: string
  workId: string
}

interface HomeCardPosition extends HomeCardRef {
  /** Obras da mesma seção, para escolher uma vizinha se esta sair da lista. */
  siblings: string[]
}

export interface HomePosition {
  scrollTop: number
  anchor: (HomeCardPosition & { offset: number }) | null
  focused: HomeCardPosition | null
}

/** O mesmo cartão; na falta dele, o vizinho mais próximo da seção (primeiro o que ocupa o seu lugar). */
export function findNearestHomeCard<T extends HomeCardRef>(target: HomeCardPosition, cards: readonly T[]): T | undefined {
  const section = cards.filter((card) => card.section === target.section)
  const exact = section.find((card) => card.workId === target.workId)
  if (exact) return exact
  const index = target.siblings.indexOf(target.workId)
  for (let distance = 1; distance < target.siblings.length; distance += 1) {
    for (const sibling of [target.siblings[index + distance], target.siblings[index - distance]]) {
      const neighbour = sibling && section.find((card) => card.workId === sibling)
      if (neighbour) return neighbour
    }
  }
  return cards.find((card) => card.workId === target.workId)
}

export function captureHomePosition(page: HTMLElement): HomePosition {
  const cards = listCards(page)
  const viewport = page.getBoundingClientRect()
  const active = cards.find(({ element }) => element.contains(document.activeElement))
  const visible = cards.filter(({ element }) => {
    const { top, bottom } = element.getBoundingClientRect()
    return bottom > viewport.top && top < viewport.bottom
  })
  const anchor = active && visible.includes(active) ? active : visible[0]
  return {
    scrollTop: page.scrollTop,
    anchor: page.scrollTop > 0 && anchor
      ? { ...describe(anchor, cards), offset: anchor.element.getBoundingClientRect().top - viewport.top }
      : null,
    focused: active ? describe(active, cards) : null
  }
}

export function restoreHomePosition(page: HTMLElement, { scrollTop, anchor, focused }: HomePosition): void {
  const cards = listCards(page)
  const target = anchor && findNearestHomeCard(anchor, cards)
  if (target) page.scrollTop += target.element.getBoundingClientRect().top - page.getBoundingClientRect().top - anchor.offset
  else page.scrollTop = scrollTop

  const focusLost = !document.activeElement || document.activeElement === document.body
  if (!focused || !focusLost) return
  const control = findNearestHomeCard(focused, cards)?.element.querySelector<HTMLElement>('.work-card__open')
    ?? page.querySelector<HTMLElement>('.home-toolbar__filter')
  control?.focus({ preventScroll: true })
}

interface HomeCardElement extends HomeCardRef { element: HTMLElement }

function listCards(page: HTMLElement): HomeCardElement[] {
  return [...page.querySelectorAll<HTMLElement>('[data-home-section] [data-work-id]')].map((element) => ({
    section: element.closest<HTMLElement>('[data-home-section]')!.dataset.homeSection!,
    workId: element.dataset.workId!,
    element
  }))
}

function describe({ section, workId }: HomeCardElement, cards: readonly HomeCardElement[]): HomeCardPosition {
  return { section, workId, siblings: cards.filter((card) => card.section === section).map((card) => card.workId) }
}
