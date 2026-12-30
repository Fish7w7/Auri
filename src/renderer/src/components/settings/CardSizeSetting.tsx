import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import type { CardSize, Work } from '@shared/contracts'
import { useAppContext } from '../../app/app-context'
import { useSaveSettings } from '../../hooks/use-save-settings'
import { LIBRARY_CARD_LAYOUT } from '../library/VirtualLibrary'
import { WorkCover } from '../work/WorkCover'
import { SettingsGroup } from './SettingRow'

const CARD_SIZES = [['small', 'Pequeno', 'Mais obras por linha'], ['medium', 'Médio', 'Equilibrado'], ['large', 'Grande', 'Mais destaque para capas']] as const
const ORDER = CARD_SIZES.map(([size]) => size)
const PREVIEW_SCALE = 0.5
/** Enche a largura máxima das Configurações mesmo no tamanho pequeno. */
const PREVIEW_CARDS = 12

/** Metade das medidas reais da Biblioteca, para a prévia manter a mesma proporção entre os tamanhos. */
export function cardPreviewMetrics(size: CardSize): { width: number; gap: number } {
  const { targetWidth, gap } = LIBRARY_CARD_LAYOUT[size]
  return { width: targetWidth * PREVIEW_SCALE, gap: gap * PREVIEW_SCALE }
}

export function adjacentCardSize(size: CardSize, key: string): CardSize | null {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[key]
  return step ? ORDER[(ORDER.indexOf(size) + step + ORDER.length) % ORDER.length] : null
}

export function CardSizeSetting() {
  const { settings } = useAppContext()
  const save = useSaveSettings()
  const [works, setWorks] = useState<Work[]>([])
  /** Passar o mouse mostra o tamanho na prévia sem trocar a preferência. */
  const [hovered, setHovered] = useState<CardSize | null>(null)
  const options = useRef<HTMLDivElement>(null)
  const { width, gap } = cardPreviewMetrics(hovered ?? settings.cardSize)

  useEffect(() => {
    let active = true
    // Sem as capas a prévia continua útil com os espaços vazios.
    void window.auri.library.query({ sort: 'last_read_desc', limit: PREVIEW_CARDS }).then((next) => { if (active) setWorks(next) }, () => undefined)
    return () => { active = false }
  }, [])

  const selectWithArrows = (event: KeyboardEvent) => {
    const next = adjacentCardSize(settings.cardSize, event.key)
    if (!next) return
    event.preventDefault()
    setHovered(null)
    save({ cardSize: next })
    options.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[ORDER.indexOf(next)]?.focus()
  }

  return <SettingsGroup id="card-size" title="Tamanho dos cards">
    <div className="card-size-preview" aria-hidden="true" style={{ '--preview-width': `${width}px`, '--preview-gap': `${gap}px` } as CSSProperties}>
      {Array.from({ length: PREVIEW_CARDS }, (_, index) => <div key={index} style={{ transitionDelay: `${index * 12}ms` }}>
        {works[index] ? <WorkCover work={works[index]} cacheOnly /> : <div className="work-cover" />}
      </div>)}
    </div>
    <div className="card-size-options" role="radiogroup" aria-label="Tamanho dos cards" ref={options} onKeyDown={selectWithArrows} onMouseLeave={() => setHovered(null)}>
      <i aria-hidden="true" style={{ transform: `translateX(${ORDER.indexOf(settings.cardSize) * 100}%)` }} />
      {CARD_SIZES.map(([cardSize, label, description]) => {
        const checked = settings.cardSize === cardSize
        return <button key={cardSize} role="radio" aria-checked={checked} tabIndex={checked ? 0 : -1} className={checked ? 'is-active' : ''} onMouseEnter={() => setHovered(cardSize)} onClick={() => save({ cardSize })}>
          <strong>{label}</strong><small>{description}</small>
        </button>
      })}
    </div>
  </SettingsGroup>
}
