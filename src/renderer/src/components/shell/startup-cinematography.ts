import type { StartupIntroKind } from '@shared/startup-intro'

/** Tempos em segundos. As capas formam o corredor, fecham-se nas hastes e o símbolo se abre. */
export const INTRO_TIMES = {
  full: { gather: 0.88, mark: 1.58, title: 1.72, hold: 2.3, reveal: 0.62 },
  short: { gather: 0, mark: 0.05, title: 0.22, hold: 0.72, reveal: 0.5 }
} as const satisfies Record<StartupIntroKind, Record<string, number>>

/** Traços do auri-icon.svg oficial, no viewBox de 1024. */
export const MARK = { left: 'M364,715 L512,317', right: 'M660,715 L512,317', dot: { cx: 512, cy: 211, r: 20 }, stroke: 70 } as const
const HALF = (660 - 512) / 1024
const APEX_Y = (317 - 512) / 1024
const FOOT_Y = (715 - 512) / 1024
const STROKE = MARK.stroke / 1024
const LEAN = Math.atan2(HALF, FOOT_Y - APEX_Y) * 180 / Math.PI
const LEG = Math.hypot(HALF, FOOT_Y - APEX_Y)
const FRAMES_PER_SECOND = 50

const clamp = (value: number) => Math.min(1, Math.max(0, value))
const mix = (from: number, to: number, t: number) => from + (to - from) * t
const cue = (time: number, from: number, to: number) => clamp((time - from) / (to - from))
const smooth = (t: number) => t * t * (3 - 2 * t)
const easeOut = (t: number) => 1 - (1 - t) ** 3
const easeInOut = (t: number) => t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2

export interface IntroStage { width: number; height: number }
export interface IntroCard { side: -1 | 1; depth: number; perSide: number }

export function introLayout({ width, height }: IntroStage) {
  const unit = height / 770
  const mark = Math.min(300, Math.max(140, height * 0.37))
  return { unit, mark, centerX: width / 2, centerY: height * 0.43, cardWidth: 172 * unit, cardHeight: 245 * unit }
}

/** Índices pares à esquerda e ímpares à direita, do mais próximo ao mais distante. */
export function introCard(index: number, total: number): IntroCard {
  return { side: index % 2 ? 1 : -1, depth: Math.floor(index / 2), perSide: Math.floor(total / 2) }
}

export function cardPose(card: IntroCard, time: number, stage: IntroStage) {
  const { unit, mark, cardWidth, cardHeight } = introLayout(stage)
  const times = INTRO_TIMES.full
  const order = card.perSide - 1 - card.depth
  const enter = easeOut(cue(time, order * 0.05, order * 0.05 + 0.62))
  const push = smooth(cue(time, 0, 1.5))
  // Cada parede se fecha como as páginas de um livro: as de trás primeiro, a da frente por cima.
  const start = times.gather - 0.08 + order * 0.03
  const fly = easeInOut(cue(time, start, start + 0.6))
  const thin = smooth(cue(fly, 0.3, 0.97))
  const hallZ = (170 - card.depth * 395 - (1 - enter) * 520 + push * 150) * unit
  const x = mix(card.side * 318 * unit, card.side * HALF / 2 * mark, fly)
  const y = mix((card.depth % 2 ? 10 : -10) * unit, (FOOT_Y + APEX_Y) / 2 * mark, fly) - Math.sin(fly * Math.PI) * 34 * unit
  const scaleX = mix(1, STROKE * mark / cardWidth, thin)
  const scaleY = mix(1, (LEG + STROKE) * mark / cardHeight, thin)
  const radius = mix(9 * unit, STROKE * mark / 2, thin)
  return {
    x, y, z: mix(hallZ, 0, fly),
    rotateY: mix(-card.side * 57, 0, smooth(cue(fly, 0, 0.7))),
    rotateZ: mix(0, -card.side * LEAN, smooth(cue(fly, 0.05, 0.6))),
    scaleX, scaleY,
    opacity: enter * (1 - cue(time, times.mark + 0.02, times.mark + 0.14)),
    shade: mix(mix(0.62, 0, cue(hallZ, -2100 * unit, 60 * unit)), 0, fly),
    ink: smooth(cue(fly, 0.8, 1)),
    radius: `${(radius / scaleX).toFixed(2)}px / ${(radius / scaleY).toFixed(2)}px`
  }
}

/** Porta triangular que nasce entre as hastes e cresce até cobrir a janela. */
export function revealDoor(progress: number, { width, height }: IntroStage) {
  const { mark, centerX, centerY } = introLayout({ width, height })
  const open = easeInOut(clamp(progress))
  const apexY = mix(centerY + APEX_Y * mark, -height * 1.1, open)
  const reach = (height - apexY) * Math.max(1.25, width / height * 0.62) * open
  return { apexX: centerX, apexY, left: centerX - reach, right: centerX + reach }
}

function sample(seconds: number, frame: (time: number) => Keyframe): Keyframe[] {
  const count = Math.max(2, Math.ceil(seconds * FRAMES_PER_SECOND) + 1)
  return Array.from({ length: count }, (_, index) => frame(seconds * index / (count - 1)))
}

const px = (value: number) => `${value.toFixed(2)}px`

/**
 * Os quadros são calculados de uma vez e entregues ao compositor: a Home é montada por trás
 * durante a cena, e uma animação por requestAnimationFrame engasgaria junto com ela.
 */
export function playIntroFilm(root: HTMLElement, kind: StartupIntroKind): Animation[] {
  const stage = { width: root.clientWidth, height: root.clientHeight }
  const { unit, mark, centerY, cardWidth, cardHeight } = introLayout(stage)
  const times = INTRO_TIMES[kind]
  const animations: Animation[] = []
  const play = (element: Element | null, frame: (time: number) => Keyframe) => {
    if (element) animations.push(element.animate(sample(times.hold, frame), { duration: times.hold * 1000, fill: 'both' }))
  }

  const hall = root.querySelector<HTMLElement>('.startup-intro__hall')
  if (hall && kind === 'full') {
    hall.style.perspective = px(1000 * unit)
    hall.style.perspectiveOrigin = `50% ${px(centerY)}`
    const cards = hall.querySelectorAll<HTMLElement>('.startup-intro__card')
    cards.forEach((element, index) => {
      const card = introCard(index, cards.length)
      const pose = (time: number) => cardPose(card, time, stage)
      Object.assign(element.style, { width: px(cardWidth), height: px(cardHeight), top: px(centerY - cardHeight / 2), marginLeft: px(-cardWidth / 2), zIndex: String(card.perSide - card.depth) })
      play(element, (time) => {
        const at = pose(time)
        return { opacity: at.opacity, transform: `translate3d(${px(at.x)}, ${px(at.y)}, ${px(at.z)}) rotateY(${at.rotateY.toFixed(2)}deg) rotateZ(${at.rotateZ.toFixed(2)}deg) scale(${at.scaleX.toFixed(4)}, ${at.scaleY.toFixed(4)})` }
      })
      play(element, (time) => ({ borderRadius: pose(time).radius }))
      play(element.querySelector('.startup-intro__shade'), (time) => ({ opacity: pose(time).shade }))
      play(element.querySelector('.startup-intro__ink'), (time) => ({ opacity: pose(time).ink }))
    })
  }

  const full = kind === 'full'
  play(root.querySelector('.startup-intro__light'), (time) => ({ opacity: full ? mix(0.35, 1, smooth(cue(time, 0.5, times.mark + 0.15))) : mix(0.4, 1, smooth(cue(time, 0, 0.4))) }))
  play(root.querySelector('.startup-intro__mark'), (time) => ({ opacity: full ? cue(time, times.mark - 0.05, times.mark + 0.08) : 1 }))
  play(root.querySelector('.startup-intro__glow'), (time) => ({ opacity: full ? Math.sin(Math.PI * cue(time, times.mark - 0.1, times.mark + 0.55)) : 0 }))
  if (!full) for (const leg of root.querySelectorAll('.startup-intro__mark path')) play(leg, (time) => {
    const drawn = easeOut(cue(time, times.mark, times.mark + 0.34))
    return { strokeDashoffset: 1 - drawn, opacity: drawn > 0.01 ? 1 : 0 }
  })
  const dotStart = times.mark + (full ? 0.04 : 0.2)
  play(root.querySelector('.startup-intro__mark circle'), (time) => {
    const drop = cue(time, dotStart, dotStart + (full ? 0.3 : 0.22))
    return { opacity: cue(drop, 0, 0.3), transform: `translateY(${px((easeOut(drop) - 1) * 150)})` }
  })
  play(root.querySelector('.startup-intro__title'), (time) => {
    const shown = easeOut(cue(time, times.title, times.title + 0.36))
    return { opacity: shown, transform: `translate(-50%, ${px((1 - shown) * mark * 0.06)})` }
  })
  return animations
}

export function playIntroReveal(root: HTMLElement, seconds: number, skipped: boolean): Animation[] {
  const stage = { width: root.clientWidth, height: root.clientHeight }
  const { width, height } = stage
  const options: KeyframeAnimationOptions = { duration: seconds * 1000, fill: 'both' }
  const door = (time: number) => revealDoor(time / seconds, stage)
  const animations: Animation[] = []
  const play = (element: Element | null, frame: (time: number) => Keyframe) => {
    if (element) animations.push(element.animate(sample(seconds, frame), options))
  }
  play(root.querySelector('.startup-intro__scene'), (time) => {
    const at = door(time)
    const apex = `${px(at.apexX)} ${px(at.apexY)}`
    return { clipPath: `polygon(evenodd, 0px 0px, ${px(width)} 0px, ${px(width)} ${px(height)}, 0px ${px(height)}, 0px 0px, ${apex}, ${px(at.left)} ${px(height)}, ${px(at.right)} ${px(height)}, ${apex}, 0px 0px)` }
  })
  root.querySelectorAll('.startup-intro__edges path').forEach((edge, index) => play(edge, (time) => {
    const at = door(time)
    return { d: `path("M${at.apexX.toFixed(2)} ${at.apexY.toFixed(2)}L${(index ? at.right : at.left).toFixed(2)} ${height}")`, opacity: Math.sin(Math.PI * cue(time, 0, seconds * 0.87)) * 0.8 } as Keyframe
  }))
  // Ao pular no meio da cena o símbolo ainda não existe; a porta se abre sobre o que estiver na tela.
  if (!skipped) {
    play(root.querySelector('.startup-intro__mark'), (time) => ({ opacity: 1 - cue(time / seconds, 0.12, 0.5), transform: `scale(${(1 + easeInOut(time / seconds) * 0.7).toFixed(4)})` }))
    play(root.querySelector('.startup-intro__title'), (time) => ({ opacity: 1 - cue(time / seconds, 0, 0.28), transform: 'translate(-50%, 0px)' }))
  }
  return animations
}
