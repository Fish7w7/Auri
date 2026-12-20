import { useLayoutEffect, useRef } from 'react'
import { navigate } from '../../app/navigation'

let focusNextView = false

export function LibraryViews({ view }: { view: 'works' | 'sources' }) {
  const navigation = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (!focusNextView) return
    focusNextView = false
    navigation.current?.querySelector<HTMLElement>('[aria-current="page"]')?.focus()
  }, [view])

  const links = [{ id: 'works', label: 'Obras', path: '/library' }, { id: 'sources', label: 'Fontes', path: '/library/sources' }]
  return <nav ref={navigation} className="library-views segmented" aria-label="Visualizações da Biblioteca">
    {links.map(({ id, label, path }) => <a key={id} className="button button--ghost" href={`#${path}`} aria-current={view === id ? 'page' : undefined} onClick={(event) => {
      event.preventDefault()
      if (view === id) return
      focusNextView = event.detail === 0
      navigate(path)
    }}>{label}</a>)}
  </nav>
}
