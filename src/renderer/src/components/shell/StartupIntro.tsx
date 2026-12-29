import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { APP_BRAND } from '@shared/constants/app-branding'
import { INTRO_COVER_LIMIT, INTRO_COVER_MINIMUM, type StartupIntroKind } from '@shared/startup-intro'
import { INTRO_TIMES, MARK, playIntroFilm, playIntroReveal } from './startup-cinematography'
import '../../styles/startup-intro.css'

const MOTION_QUERY = '(prefers-reduced-motion: reduce)'
const COVERS_TIMEOUT_MS = 700
const SKIP_REVEAL_SECONDS = 0.45

interface Film { kind: StartupIntroKind; covers: string[] }
const SHORT_FILM: Film = { kind: 'short', covers: [] }

/** A abertura não espera as capas: sem um número par e suficiente a tempo, usa a versão curta. */
export async function resolveIntroFilm(load: () => Promise<string[]>, decode: (cover: string) => Promise<unknown>, timeoutMs = COVERS_TIMEOUT_MS): Promise<Film> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const covers = (async () => {
    const loaded = (await load()).slice(0, INTRO_COVER_LIMIT)
    const decoded = await Promise.allSettled(loaded.map(decode))
    const usable = loaded.filter((_, index) => decoded[index].status === 'fulfilled')
    return usable.slice(0, usable.length - usable.length % 2)
  })()
  const timeout = new Promise<string[]>((resolve) => { timer = setTimeout(() => resolve([]), timeoutMs) })
  try {
    const usable = await Promise.race([covers, timeout])
    return usable.length >= INTRO_COVER_MINIMUM ? { kind: 'full', covers: usable } : SHORT_FILM
  } catch { return SHORT_FILM } finally { clearTimeout(timer) }
}

function decodeCover(source: string): Promise<void> {
  const image = new Image()
  image.src = source
  return image.decode()
}

export function StartupIntro({ intro, ready, onComplete }: {
  intro: StartupIntroKind | null
  ready: boolean
  onComplete(): void
}) {
  const [reduced, setReduced] = useState(() => window.matchMedia(MOTION_QUERY).matches)
  const [film, setFilm] = useState<Film | null>(intro === 'short' ? SHORT_FILM : null)
  const [settled, setSettled] = useState(false)
  const [skipped, setSkipped] = useState(false)
  const [interrupted, setInterrupted] = useState(() => document.hidden)
  const root = useRef<HTMLElement>(null)
  const fullMotion = intro !== null && !reduced && !interrupted
  const leaving = fullMotion && ready && (settled || skipped)

  useEffect(() => {
    const motion = window.matchMedia(MOTION_QUERY)
    const updateMotion = () => {
      setReduced(motion.matches)
      if (motion.matches) setInterrupted(true)
    }
    const onVisibility = () => { if (document.hidden) setInterrupted(true) }
    motion.addEventListener('change', updateMotion)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      motion.removeEventListener('change', updateMotion)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  useEffect(() => {
    if (intro !== 'full') return
    let active = true
    void resolveIntroFilm(() => window.auriStartup?.loadIntroCovers() ?? Promise.resolve([]), decodeCover)
      .then((next) => { if (active) setFilm(next) })
    return () => { active = false }
  }, [intro])

  useLayoutEffect(() => {
    if (!fullMotion || !film || !root.current) return
    const element = root.current
    const startedAt = performance.now()
    let animations = playIntroFilm(element, film.kind)
    const onResize = () => {
      for (const animation of animations) animation.cancel()
      animations = playIntroFilm(element, film.kind)
      for (const animation of animations) animation.currentTime = performance.now() - startedAt
    }
    const timer = window.setTimeout(() => setSettled(true), INTRO_TIMES[film.kind].hold * 1000)
    window.addEventListener('resize', onResize)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('resize', onResize)
      for (const animation of animations) animation.cancel()
    }
  }, [film, fullMotion])

  useLayoutEffect(() => {
    if (ready && !fullMotion) onComplete()
  }, [fullMotion, onComplete, ready])

  useLayoutEffect(() => {
    if (!leaving || !root.current) return
    const seconds = skipped ? SKIP_REVEAL_SECONDS : INTRO_TIMES[film?.kind ?? 'short'].reveal
    const animations = playIntroReveal(root.current, seconds, skipped && !settled)
    const timer = window.setTimeout(onComplete, seconds * 1000)
    return () => {
      window.clearTimeout(timer)
      for (const animation of animations) animation.cancel()
    }
    // A saída começa uma única vez; o que mudar depois não a reinicia.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaving])

  useEffect(() => {
    if (!ready || !fullMotion || leaving) return
    const skipWithEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.altKey || event.ctrlKey || event.metaKey) return
      event.preventDefault()
      setSkipped(true)
    }
    window.addEventListener('keydown', skipWithEscape)
    return () => window.removeEventListener('keydown', skipWithEscape)
  }, [fullMotion, leaving, ready])

  return <section
    className="startup-intro"
    ref={root}
    aria-label="Abertura do Auri"
    data-phase={leaving ? 'reveal' : fullMotion && !settled ? 'film' : 'hold'}
    data-film={fullMotion ? film?.kind ?? 'loading' : 'still'}
  >
    <div className="startup-intro__scene">
      <div className="startup-intro__light" aria-hidden="true" />
      {fullMotion && film?.kind === 'full' && <div className="startup-intro__hall" aria-hidden="true">
        {film.covers.map((cover, index) => <div className="startup-intro__card" key={index}>
          <img src={cover} alt="" draggable={false} /><i className="startup-intro__shade" /><i className="startup-intro__ink" />
        </div>)}
      </div>}
      <div className="startup-intro__glow" aria-hidden="true" />
      <svg className="startup-intro__mark" viewBox="0 0 1024 1024" aria-hidden="true">
        <path pathLength={1} d={MARK.left} /><path pathLength={1} d={MARK.right} />
        <circle {...MARK.dot} />
      </svg>
      <div className="startup-intro__title">
        <h1>{APP_BRAND.name}</h1>
        {fullMotion && <p>Histórias ganham vida</p>}
      </div>
    </div>
    {leaving && <svg className="startup-intro__edges" aria-hidden="true"><path /><path /></svg>}
    {!ready && <p className={fullMotion && !settled ? 'sr-only' : 'startup-intro__status'} role="status">Preparando sua biblioteca…</p>}
    {ready && fullMotion && <button className="startup-intro__skip" type="button" onClick={() => setSkipped(true)} disabled={leaving} aria-keyshortcuts="Escape">
      Pular introdução <kbd aria-hidden="true">Esc</kbd>
    </button>}
  </section>
}
