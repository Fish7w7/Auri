import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type RefObject } from 'react'
import { capitalize, describeDay, lineAt, yearCells, type RetrospectiveStory } from '../../lib/retrospective'
import { AWAKE, busiest, openingCovers, paintFace, paintLines, paintPoster, prepareCanvas, type FaceState, type RetrospectiveArt } from '../../lib/retrospective-art'
import { mapDomainError, pluralize } from '../../lib/format'
import { useToast } from '../ui/Toast'

export interface SceneProps {
  story: RetrospectiveStory
  art: RetrospectiveArt
  size: { width: number; height: number }
  /** A cena já foi mostrada; a entrada dela roda uma vez. */
  entered: boolean
  current: boolean
  still: boolean
  beforeNext: RefObject<(() => boolean) | null>
  onReplay(): void
}

const styleVars = (values: Record<`--${string}`, string | number>) => values as CSSProperties
const easeOut = (value: number) => 1 - (1 - Math.min(1, Math.max(0, value))) ** 3

/** Roda `frame` de 0 a 1 uma vez, quando a cena entra. */
function useEntrance(entered: boolean, still: boolean, duration: number, frame: (progress: number) => void): void {
  const latest = useRef(frame)
  latest.current = frame
  useEffect(() => {
    if (!entered) return
    if (still) { latest.current(1); return }
    const startedAt = performance.now()
    let handle = 0
    const step = (now: number) => {
      const progress = Math.min(1, Math.max(0, (now - startedAt) / duration))
      latest.current(progress)
      if (progress < 1) handle = requestAnimationFrame(step)
    }
    handle = requestAnimationFrame(step)
    return () => cancelAnimationFrame(handle)
  }, [duration, entered, still])
}

function Cover({ art, id, alt = '', className, style }: { art: RetrospectiveArt; id: string; alt?: string; className?: string; style?: CSSProperties }) {
  return <img src={art.covers.get(id)?.src} alt={alt} className={className} style={style} draggable={false} />
}

export function OpeningScene({ story, art, still }: SceneProps) {
  const mosaic = useRef<HTMLDivElement>(null)
  const cells = useMemo(() => yearCells(story.year), [story.year])
  const covers = useMemo(() => openingCovers(story), [story])
  useLayoutEffect(() => {
    if (still || !mosaic.current) return
    const reach = mosaic.current.clientWidth
    const animations = Array.from(mosaic.current.children, (tile, index) => {
      const angle = Math.random() * Math.PI * 2
      const distance = reach * (0.5 + Math.random() * 0.55)
      return tile.animate([
        { opacity: 0, transform: `translate3d(${Math.cos(angle) * distance}px, ${Math.sin(angle) * distance * 0.7}px, ${500 + Math.random() * 420}px) rotateY(${Math.random() * 160 - 80}deg) rotateZ(${Math.random() * 90 - 45}deg)` },
        { opacity: 1, offset: 0.25 },
        { opacity: 1, transform: 'none' }
      ], { duration: 1350, delay: 120 + cells[index].x * 34 + Math.random() * 260, easing: 'cubic-bezier(.2, .85, .25, 1)', fill: 'backwards' })
    })
    return () => { for (const animation of animations) animation.cancel() }
  }, [cells, still])
  return <div className="retro-view">
    <div className="retro-digits" ref={mosaic} role="img" aria-label={`${story.year}, formado pelas capas das obras do ano`}>
      {cells.map(({ x, y }, index) => <Cover key={index} art={art} id={covers[index % covers.length]} style={{ left: `calc(var(--cell) * ${x})`, top: `calc(var(--cell) * ${y * 1.5})` }} />)}
    </div>
    <div className="retro-say"><h1>O seu ano no Auri</h1><p>{story.span}</p></div>
  </div>
}

export function ChaptersScene({ story, art, size, entered, current, still }: SceneProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const counter = useRef<HTMLSpanElement>(null)
  const progress = useRef(0)
  const [focus, setFocus] = useState<number | null>(null)
  const draw = useCallback(() => {
    const target = canvas.current && prepareCanvas(canvas.current)
    if (target) paintLines(target.context, story, art.colors, { x: 0, y: 0, width: target.width, height: target.height }, progress.current, focus ?? undefined)
  }, [art, focus, story])
  useLayoutEffect(draw, [draw, size])
  useEffect(() => { if (!current) setFocus(null) }, [current])
  useEntrance(entered, still, 2600, (value) => {
    progress.current = 1 - (1 - value) ** 2.4
    if (counter.current) counter.current.textContent = Math.round(story.chapters * progress.current).toLocaleString('pt-BR')
    draw()
  })
  const inspect = (event: PointerEvent<HTMLCanvasElement>) => {
    if (progress.current < 1) return
    const { left, width } = event.currentTarget.getBoundingClientRect()
    setFocus(lineAt(story, event.clientX - left, width))
  }
  const line = focus === null ? null : story.lines[focus]
  const session = line && story.sessions[line.session]
  const { adjustments } = story
  let labelEnd = 0
  return <div className="retro-view">
    <div className="retro-say">
      <h2><span className="retro-big" ref={counter} aria-hidden="true">0</span><span className="sr-only">{story.chapters.toLocaleString('pt-BR')} </span><span>{`${story.chapters === 1 ? 'capítulo lido' : 'capítulos lidos'} em ${pluralize(story.works.length, 'obra', 'obras')}`}</span></h2>
      <p className="retro-note">Cada linha é um capítulo, na cor da capa. Passe o mouse para ver qual.{adjustments.count > 0 && ` ${adjustments.count === 1 ? 'Um acerto' : `${adjustments.count} acertos`} de progresso, com ${pluralize(adjustments.chapters, 'capítulo', 'capítulos')}, ${adjustments.count === 1 ? 'ficou' : 'ficaram'} fora da conta.`}</p>
    </div>
    <canvas className="retro-lines" ref={canvas} aria-hidden="true" onPointerMove={inspect} onPointerLeave={() => setFocus(null)} />
    <div className="retro-months" aria-hidden="true">{story.months.map((month, index) => {
      const start = size.width * month.from / story.chapters + index * 4
      const left = Math.max(16, start, labelEnd)
      labelEnd = left + 40
      return left + 32 <= size.width && <span key={month.name} style={{ left }}>{month.shortName}</span>
    })}</div>
    <div className={`retro-peek ${line ? 'is-on' : ''}`} aria-hidden="true">{line && session && <>
      <Cover art={art} id={story.works[line.work].id} />
      <div><strong>{story.works[line.work].title}</strong><span>{session.firstChapter === null ? 'Lido' : `Capítulo ${session.firstChapter + line.offset}`} em {describeDay(session.day)}</span></div>
    </>}</div>
  </div>
}

export function FavoriteScene({ story, art, size, current, beforeNext }: SceneProps) {
  const [winner, ...others] = story.favorites
  const [options] = useState(() => [...story.favorites].map((work) => ({ work, order: Math.random() })).sort((left, right) => left.order - right.order).map(({ work }) => work))
  const [answer, setAnswer] = useState<{ guess: string | null } | null>(null)
  const [lifted, setLifted] = useState(false)
  const view = useRef<HTMLDivElement>(null)
  const star = useRef<HTMLDivElement>(null)
  const picks = useRef<HTMLDivElement>(null)
  const open = answer !== null

  // A capa vencedora já é a grande: antes da resposta ela só fica encolhida no lugar da opção.
  useLayoutEffect(() => {
    const slot = picks.current?.querySelector<HTMLElement>('[data-winner]')
    if (!slot || !star.current || !picks.current || !view.current) return
    const { offsetWidth: width, offsetHeight: height, offsetLeft: left } = star.current
    const x = picks.current.offsetLeft + slot.offsetLeft - left
    const y = picks.current.offsetTop - picks.current.offsetHeight / 2 + slot.offsetTop - (view.current.clientHeight - height) / 2
    star.current.style.setProperty('--slot', `translate(${x}px, ${y}px) scale(${slot.offsetWidth / width})`)
  }, [size])

  useEffect(() => {
    if (!current || open) return
    beforeNext.current = () => { setAnswer({ guess: null }); return true }
    return () => { beforeNext.current = null }
  }, [beforeNext, current, open])

  const guessed = answer?.guess ? story.works.find((work) => work.id === answer.guess) : null
  const verdict = !guessed ? 'Sua obra do ano' : guessed.id === winner.id ? 'Você acertou. Esta é a sua obra do ano' : `Não foi “${guessed.title}”. A sua obra do ano é`
  return <div className={open ? 'is-open' : ''} data-hold={open ? undefined : ''}>
    <div className="retro-haze" data-depth=".16" style={{ backgroundImage: `url(${art.haze})` }} />
    <div className="retro-view" ref={view}>
      <div className={`retro-star ${lifted ? 'is-lifted' : ''}`} ref={star}><Cover art={art} id={winner.id} alt={open ? `Capa de ${winner.title}` : ''} /></div>
      <div className="retro-ask" inert={open}>
        <h2>{story.favoriteLeadsDays ? 'Qual destas te trouxe de volta mais vezes?' : 'Qual destas foi a sua obra do ano?'}</h2>
        <div className="retro-picks" ref={picks}>{options.map((work, index) => {
          const isWinner = work.id === winner.id
          const lift = (value: boolean) => isWinner ? () => setLifted(value) : undefined
          return <button key={work.id} type="button" data-winner={isWinner ? '' : undefined} style={styleVars({ '--fall': `${(index - 1) * 9 + (index === 1 ? 6 : 0)}deg` })}
            onPointerEnter={lift(true)} onPointerLeave={lift(false)} onFocus={lift(true)} onBlur={lift(false)} onClick={() => { setLifted(false); setAnswer({ guess: work.id }) }}>
            <Cover art={art} id={work.id} /><span>{work.title}</span>
          </button>
        })}</div>
        <button className="retro-tell" type="button" onClick={() => setAnswer({ guess: null })}>Mostrar a resposta</button>
      </div>
      <div className="retro-say" aria-live="polite">{open && <>
        <p className="retro-verdict">{verdict}</p>
        <h2>{winner.title}</h2>
        <p>{pluralize(winner.chapters, 'capítulo', 'capítulos')} em {winner.days} dias diferentes. {story.favoriteLeadsDays ? 'Nenhuma outra obra te trouxe de volta tantas vezes.' : 'Entre as que mais te trouxeram de volta, foi a que mais rendeu.'}</p>
        <div className="retro-runners">{others.map((work) => <div key={work.id}><Cover art={art} id={work.id} /><span><strong>{work.title}</strong>{pluralize(work.chapters, 'capítulo', 'capítulos')} em {pluralize(work.days, 'dia', 'dias')}</span></div>)}</div>
      </>}</div>
    </div>
  </div>
}

const WORD_COVERS = 6

export function WordScene({ story, art, size }: SceneProps) {
  const word = useRef<HTMLDivElement>(null)
  const { text, works, second } = story.word ?? { text: '', works: [], second: null }
  useLayoutEffect(() => {
    const element = word.current
    if (!element || !size.width) return
    element.style.fontSize = '100px'
    element.style.fontSize = `${Math.min(size.width * 0.86 / element.offsetWidth * 100, size.height * 0.5)}px`
  }, [size, text])
  const covers = [...works].sort((left, right) => story.works[right].chapters - story.works[left].chapters).slice(0, WORD_COVERS)
  return <div className="retro-view">
    <div className="retro-say"><h2>A palavra que mais aparece nos títulos que você leu</h2><p>Está em {works.length} das {story.works.length} obras.{second && (second.count === works.length ? ` “${second.text}” empatou.` : ` “${second.text}” ficou em segundo, com ${second.count}.`)}</p></div>
    <div className="retro-word" ref={word} data-depth=".22" role="img" aria-label={text}>{[...text].map((letter, index) => <i key={index} style={{ transitionDelay: `${index * 45}ms` }}>{letter}</i>)}</div>
    <div className="retro-hand" aria-hidden="true">{covers.map((work, index) => {
      const offset = index - (covers.length - 1) / 2
      return <Cover key={work} art={art} id={story.works[work].id} style={{ ...styleVars({ '--turn': `${offset * 2.6}deg`, '--drop': `${Math.abs(offset) ** 1.7 * 0.9}cqh` }), transitionDelay: `${260 + index * 70}ms` }} />
    })}</div>
  </div>
}

export function HoursScene({ story }: SceneProps) {
  const { period, hours } = story
  const top = Math.max(...hours)
  // O dia começa ao meio-dia para a madrugada ficar inteira no centro.
  const order = Array.from({ length: 24 }, (_, index) => (index + 12) % 24)
  return <div className="retro-view">
    <div className="retro-say"><h2>{period.headline}</h2><p>{period.chapters.toLocaleString('pt-BR')} dos {pluralize(story.chapters, 'capítulo', 'capítulos')} entraram no Auri {period.range}.</p></div>
    <div className="retro-hours" aria-hidden="true">{order.map((hour, index) => <div key={hour} className={period.hours.includes(hour) ? 'is-lit' : ''} style={styleVars({ '--share': `${hours[hour] / top * 84}%`, '--order': index })}><i /><span>{hour}h</span></div>)}</div>
  </div>
}

const PILE_LABEL = 90

export function MonthsScene({ story, art, size }: SceneProps) {
  const piles = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLDivElement>(null)
  const { months, bestDay } = story
  const compact = months.length > 6
  useLayoutEffect(() => {
    const box = piles.current
    const title = heading.current
    if (!box || !title || !size.width) return
    const titleEnd = title.offsetLeft + title.offsetWidth
    const titleBottom = title.offsetTop + title.offsetHeight + 24
    // As pilhas sob o título param antes dele; as outras usam a altura toda.
    const step = Math.min(...Array.from(box.children, (child, index) => {
      const pile = child as HTMLElement
      const cover = pile.firstElementChild as HTMLElement
      const ceiling = box.offsetLeft + pile.offsetLeft < titleEnd ? Math.max(0, titleBottom - box.offsetTop) : 0
      return Math.max(0, box.clientHeight - PILE_LABEL - cover.offsetHeight - ceiling) / Math.max(1, months[index].works.length - 1)
    }), 24)
    box.style.setProperty('--step', `${step}px`)
  }, [months, size])
  return <div className="retro-view">
    <div className="retro-say" ref={heading}><h2>{capitalize(busiest(story).name)} foi o seu maior mês</h2><p>O maior dia foi {bestDay.label}: {pluralize(bestDay.chapters, 'capítulo', 'capítulos')} de {pluralize(bestDay.works, 'obra', 'obras')}.</p></div>
    <div className="retro-piles" ref={piles} style={styleVars({ '--months': months.length })}>{months.map((month, index) => <div key={month.name}>
      <div className="retro-stack" aria-hidden="true">{month.works.map((work, position) => <Cover key={work} art={art} id={story.works[work].id} style={{ ...styleVars({ '--level': position, '--month': index }), zIndex: month.works.length - position }} />)}</div>
      <strong>{capitalize(compact ? month.shortName : month.name)}</strong>
      <span>{compact ? `${month.chapters.toLocaleString('pt-BR')} cap.` : `${pluralize(month.chapters, 'capítulo', 'capítulos')}, ${pluralize(month.works.length, 'obra', 'obras')}`}</span>
    </div>)}</div>
  </div>
}

const FACE_CENTER = 0.38
const FACE_DESCRIPTION = { owl: 'coruja', rooster: 'galo', cat: 'gato' } as const

export function ProfileScene({ story, art, size, entered, current, still }: SceneProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const face = useRef<FaceState>({ grow: 0, open: 0, look: [0, 0] })
  const { profile, period } = story
  const draw = useCallback(() => {
    const target = canvas.current && prepareCanvas(canvas.current)
    if (target) paintFace(target.context, story, art.colors, { x: target.width / 2, y: target.height * 0.575 }, Math.min(target.height * 0.36, target.width * 0.17), face.current)
  }, [art, story])
  useLayoutEffect(draw, [draw, size])
  useEntrance(entered, still, 2300, (progress) => {
    // Acorda, abre os olhos e pisca uma vez.
    const blink = progress > 0.82 && progress < 0.94 ? Math.abs((progress - 0.88) / 0.06) : 1
    face.current = progress === 1 ? { ...AWAKE, look: face.current.look } : { grow: easeOut(progress / 0.62), open: easeOut((progress - 0.5) / 0.16) * blink, look: face.current.look }
    draw()
  })
  useEffect(() => {
    if (!current || still) return
    const follow = (event: globalThis.PointerEvent) => {
      const box = canvas.current?.parentElement?.getBoundingClientRect()
      if (!box) return
      const x = event.clientX - box.left - box.width / 2
      const y = event.clientY - box.top - box.height * FACE_CENTER
      const distance = Math.hypot(x, y) || 1
      const pull = Math.min(1, distance / (box.height * 0.4)) / distance
      face.current = { ...face.current, look: [x * pull, y * pull] }
      if (face.current.open === 1) draw()
    }
    window.addEventListener('pointermove', follow)
    return () => window.removeEventListener('pointermove', follow)
  }, [current, draw, still])
  const average = Math.round(story.chapters / story.days)
  const reasons = [
    [pluralize(period.chapters, 'capítulo', 'capítulos'), `${period.chapters === 1 ? 'entrou' : 'entraram'} ${period.range}`],
    [pluralize(story.works.length, 'obra', 'obras'), `e a mais lida tem ${profile.topShare < 0.15 ? 'só ' : ''}${Math.round(profile.topShare * 100)}% dos capítulos`],
    [pluralize(story.days, 'dia de leitura', 'dias de leitura'), `com ${pluralize(average, 'capítulo', 'capítulos')} em cada um, em média`]
  ]
  return <div className="retro-view">
    <canvas className="retro-face" ref={canvas} role="img" aria-label={`Rosto de ${FACE_DESCRIPTION[profile.animal]}: um olho mostra os capítulos por hora do dia, e o outro, cada obra na cor da capa`} />
    <div className="retro-say"><h2>{profile.name.join(' ')}</h2><div className="retro-reasons">{reasons.map(([value, detail]) => <p key={value}><strong>{value}</strong> {detail}</p>)}</div></div>
  </div>
}

export function PosterScene({ story, art, onReplay }: SceneProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [saving, setSaving] = useState(false)
  const { showToast } = useToast()
  useLayoutEffect(() => { if (canvas.current) paintPoster(canvas.current, story, art) }, [art, story])
  const save = async () => {
    setSaving(true)
    try {
      const blob = await new Promise<Blob | null>((resolve) => canvas.current!.toBlob(resolve, 'image/png'))
      if (!blob) throw new Error('Não foi possível gerar o pôster.')
      const saved = await window.auri.library.saveRetrospectivePoster({ year: story.year, image: new Uint8Array(await blob.arrayBuffer()) })
      if (saved) showToast({ kind: 'success', message: 'Pôster salvo.' })
    } catch (error) {
      showToast({ kind: 'error', message: mapDomainError(error) })
    } finally { setSaving(false) }
  }
  return <div className="retro-view">
    <canvas className="retro-poster-image" ref={canvas} width={1080} height={1440} role="img" aria-label="Pôster com o resumo do ano" />
    <div className="retro-say">
      <h2>Esse foi o seu {story.year}</h2>
      <p>{story.profile.animal === 'owl' ? 'Guarde o pôster ou mande para alguém que também não dorme.' : 'Guarde o pôster ou mande para quem lê com você.'}</p>
      <div className="retro-actions"><button type="button" className="is-main" disabled={saving} onClick={() => void save()}>Salvar imagem</button><button type="button" onClick={onReplay}>Ver de novo</button></div>
    </div>
  </div>
}
