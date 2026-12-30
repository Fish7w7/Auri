import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type WheelEvent } from 'react'
import type { RetrospectiveSceneId, RetrospectiveStory } from '../../lib/retrospective'
import type { RetrospectiveArt } from '../../lib/retrospective-art'
import { IconButton } from '../ui/Button'
import { ChaptersScene, FavoriteScene, HoursScene, MonthsScene, OpeningScene, PosterScene, ProfileScene, WordScene, type SceneProps } from './scenes'
import '../../styles/retrospective.css'

/** Alturas em relação à janela: os quadros são maiores que ela, então os cortes só aparecem na descida. */
const PANEL_HEIGHT = 1.18
const GUTTER = 0.1
const PANEL_STEP = PANEL_HEIGHT + GUTTER
const PANEL_OVERFLOW = (PANEL_HEIGHT - 1) / 2
const MOTION_QUERY = '(prefers-reduced-motion: reduce)'

const SCENES: Record<RetrospectiveSceneId, { label: string; Component: (props: SceneProps) => React.JSX.Element }> = {
  opening: { label: 'Abertura', Component: OpeningScene },
  chapters: { label: 'Capítulos', Component: ChaptersScene },
  favorite: { label: 'Obra do ano', Component: FavoriteScene },
  word: { label: 'Palavra do ano', Component: WordScene },
  hours: { label: 'Horário', Component: HoursScene },
  months: { label: 'Mês a mês', Component: MonthsScene },
  profile: { label: 'Seu perfil', Component: ProfileScene },
  poster: { label: 'Pôster', Component: PosterScene }
}

/** Cortes paralelos entre um quadro e o seguinte, alternando a inclinação. */
function panelClip(index: number, total: number): string {
  const cut = (visible: boolean) => visible ? '8cqh' : '0px'
  const top = index > 0
  const bottom = index < total - 1
  const topRight = top && index % 2 === 1
  const bottomLeft = bottom && index % 2 === 0
  return `polygon(0 ${cut(top && !topRight)}, 100% ${cut(topRight)}, 100% calc(100% - ${cut(bottom && !bottomLeft)}), 0 calc(100% - ${cut(bottomLeft)}))`
}

export function RetrospectiveFilm({ story, art, onReplay, onClose }: { story: RetrospectiveStory; art: RetrospectiveArt; onReplay(): void; onClose(): void }) {
  const root = useRef<HTMLDivElement>(null)
  const strip = useRef<HTMLDivElement>(null)
  const [scene, setScene] = useState(0)
  const [entered, setEntered] = useState<ReadonlySet<number>>(() => new Set([0]))
  const [size, setSize] = useState({ width: 0, height: 0 })
  const still = useMemo(() => window.matchMedia(MOTION_QUERY).matches, [])
  const camera = useRef({ at: PANEL_OVERFLOW, frame: 0, busyUntil: 0, wheelAt: 0 })
  /** Uma cena pode usar o avanço para revelar algo antes de passar adiante. */
  const beforeNext = useRef<(() => boolean) | null>(null)
  const total = story.scenes.length

  const point = useCallback((at: number) => {
    camera.current.at = at
    const height = root.current?.clientHeight ?? 0
    if (!strip.current) return
    strip.current.style.transform = `translate3d(0, ${-at * height}px, 0)`
    // Camadas com profundidade se movem um pouco mais devagar que o quadro.
    for (const layer of strip.current.querySelectorAll<HTMLElement>('[data-depth]')) {
      const panel = Number(layer.closest<HTMLElement>('[data-panel]')?.dataset.panel)
      layer.style.translate = `0 ${(at - panel * PANEL_STEP - PANEL_OVERFLOW) * Number(layer.dataset.depth) * height}px`
    }
  }, [])

  useLayoutEffect(() => {
    const element = root.current
    if (!element) return
    const measure = () => {
      setSize({ width: element.clientWidth, height: element.clientHeight })
      point(camera.current.at)
    }
    measure()
    element.focus()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    const state = camera.current
    return () => { observer.disconnect(); cancelAnimationFrame(state.frame) }
  }, [point])

  const go = useCallback((target: number) => {
    const next = Math.max(0, Math.min(total - 1, target))
    if (next === scene) return
    const state = camera.current
    const from = state.at
    const to = next * PANEL_STEP + PANEL_OVERFLOW
    const enter = () => setEntered((current) => current.has(next) ? current : new Set(current).add(next))
    cancelAnimationFrame(state.frame)
    setScene(next)
    root.current?.focus()
    if (still) { point(to); enter(); return }
    const duration = 950 + Math.min(3, Math.abs(next - scene) - 1) * 180
    const startedAt = performance.now()
    state.busyUntil = startedAt + duration * 0.72
    let shown = false
    const step = (now: number) => {
      const progress = Math.min(1, Math.max(0, (now - startedAt) / duration))
      const eased = progress < 0.5 ? 8 * progress ** 4 : 1 - (-2 * progress + 2) ** 4 / 2
      point(from + (to - from) * eased)
      if (!shown && progress > 0.55) { shown = true; enter() }
      if (progress < 1) state.frame = requestAnimationFrame(step)
    }
    state.frame = requestAnimationFrame(step)
  }, [point, scene, still, total])

  const move = useCallback((direction: 1 | -1) => {
    const state = camera.current
    if (performance.now() < state.busyUntil) return
    if (direction > 0 && beforeNext.current?.()) { state.busyUntil = performance.now() + 900; return }
    go(scene + direction)
  }, [go, scene])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || document.querySelector('dialog[open]')) return
      const onButton = event.target instanceof Element && event.target.closest('button') !== null
      if (onButton && (event.key === ' ' || event.key === 'Enter')) return
      const direction = ({ ArrowDown: 1, ArrowRight: 1, PageDown: 1, ' ': 1, Enter: 1, ArrowUp: -1, ArrowLeft: -1, PageUp: -1 } as const)[event.key]
      if (direction) move(direction)
      else if (event.key === 'Home') go(0)
      else if (event.key === 'End') go(total - 1)
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [go, move, total])

  const onWheel = (event: WheelEvent) => {
    const now = performance.now()
    const state = camera.current
    // O touchpad continua enviando eventos depois do gesto; só um gesto novo passa de cena.
    const newGesture = now - state.wheelAt > 140 || now > state.busyUntil + 500
    state.wheelAt = now
    if (Math.abs(event.deltaY) > 8 && newGesture) move(event.deltaY > 0 ? 1 : -1)
  }
  const onClick = (event: MouseEvent) => {
    if (event.target instanceof Element && event.target.closest('button, [data-hold]')) return
    move(1)
  }

  return <div className={`retro ${still ? 'retro--still' : ''}`} ref={root} tabIndex={-1} role="region" aria-roledescription="apresentação" aria-label={`Retrospectiva ${story.year}`} onWheel={onWheel} onClick={onClick}>
    <div className="retro-strip" ref={strip}>
      {story.scenes.map((id, index) => {
        const { label, Component } = SCENES[id]
        return <section key={id} data-panel={index} className={`retro-panel retro-scene-${id} ${entered.has(index) ? 'is-on' : ''}`} aria-label={label} inert={index !== scene} style={{ top: `${index * PANEL_STEP * 100}cqh`, clipPath: panelClip(index, total) }}>
          <Component story={story} art={art} size={size} entered={entered.has(index)} current={index === scene} still={still} beforeNext={beforeNext} onReplay={onReplay} />
        </section>
      })}
    </div>
    <div className="retro-controls" data-dark={story.scenes[scene] === 'word' || undefined}>
      <IconButton icon="x-circle" label="Fechar retrospectiva (Esc)" onClick={onClose} />
      <nav aria-label="Cenas">{story.scenes.map((id, index) => <button key={id} type="button" aria-label={SCENES[id].label} title={SCENES[id].label} aria-current={index === scene ? 'step' : undefined} onClick={() => go(index)} />)}</nav>
    </div>
    <p className={`retro-hint ${scene > 0 ? 'is-gone' : ''}`}>Role, clique ou use as setas</p>
    <p className="sr-only" aria-live="polite">{`Cena ${scene + 1} de ${total}: ${SCENES[story.scenes[scene]].label}`}</p>
  </div>
}
