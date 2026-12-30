import type { RetrospectiveStory } from './retrospective'
import { createCanvas } from './canvas'
import { pluralize } from './format'
import { DIGIT_COLUMNS, capitalize, linePosition, yearCells } from './retrospective'

export interface RetrospectiveArt {
  covers: Map<string, HTMLImageElement>
  /** Cor de cada obra, na ordem de `story.works`. */
  colors: string[]
  /** Capa favorita desfocada, para o fundo da cena. */
  haze: string
}

const IVORY = '#f7f0da'
const CHAMPAGNE = '#d6c08a'
const SOFT = '#bec5cf'
const FONT = '"Segoe UI Variable Display", "Segoe UI", sans-serif'
const NEUTRAL_COLOR = 'hsl(42 18% 74%)'

/** Cor viva mais presente na capa, clareada para aparecer sobre o fundo escuro. */
export function vividColor(pixels: ArrayLike<number>): string {
  const bins = Array.from({ length: 18 }, () => ({ weight: 0, hue: 0, saturation: 0 }))
  for (let index = 0; index < pixels.length; index += 4) {
    const [red, green, blue] = [pixels[index] / 255, pixels[index + 1] / 255, pixels[index + 2] / 255]
    const max = Math.max(red, green, blue)
    const min = Math.min(red, green, blue)
    const chroma = max - min
    if (chroma < 0.12) continue
    const sector = max === red ? ((green - blue) / chroma + 6) % 6 : max === green ? (blue - red) / chroma + 2 : (red - green) / chroma + 4
    const hue = sector * 60
    const bin = bins[Math.floor(hue / 20) % 18]
    const weight = chroma * chroma
    bin.weight += weight
    bin.hue += hue * weight
    bin.saturation += chroma / (1 - Math.abs(max + min - 1) || 1) * weight
  }
  const top = bins.reduce((best, next) => next.weight > best.weight ? next : best)
  if (top.weight < 1) return NEUTRAL_COLOR
  const saturation = Math.min(88, Math.max(48, top.saturation / top.weight * 100))
  return `hsl(${Math.round(top.hue / top.weight)} ${Math.round(saturation)}% 62%)`
}

function placeholderCover(title: string): string {
  const { canvas, context } = createCanvas(300, 450)
  const ground = context.createLinearGradient(0, 0, 300, 450)
  ground.addColorStop(0, '#2c3d5a')
  ground.addColorStop(1, '#141e30')
  context.fillStyle = ground
  context.fillRect(0, 0, 300, 450)
  context.fillStyle = SOFT
  context.font = `700 150px ${FONT}`
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillText(title.trim().charAt(0).toLocaleUpperCase('pt-BR'), 150, 230)
  return canvas.toDataURL('image/png')
}

async function loadCover(id: string, title: string): Promise<HTMLImageElement> {
  const image = new Image()
  try {
    // Só o que já está no computador: a retrospectiva não espera downloads.
    const { dataUrl } = await window.auri.covers.get({ workId: id, cacheOnly: true })
    if (!dataUrl) throw new Error('Capa indisponível.')
    image.src = dataUrl
    await image.decode()
  } catch {
    image.src = placeholderCover(title)
    await image.decode()
  }
  return image
}

export async function loadRetrospectiveArt(story: RetrospectiveStory, coverWorks: ReadonlyArray<{ id: string; title: string }>): Promise<RetrospectiveArt> {
  const covers = new Map(await Promise.all(coverWorks.map(async ({ id, title }) => [id, await loadCover(id, title)] as const)))
  const sample = createCanvas(40, 60).context
  const colors = story.works.map(({ id }) => {
    sample.clearRect(0, 0, 40, 60)
    sample.drawImage(covers.get(id)!, 0, 0, 40, 60)
    return vividColor(sample.getImageData(0, 0, 40, 60).data)
  })
  const { canvas, context } = createCanvas(320, 480)
  context.filter = 'blur(24px) saturate(1.25)'
  context.drawImage(covers.get(story.favorites[0].id)!, -40, -60, 400, 600)
  return { covers, colors, haze: canvas.toDataURL('image/jpeg', 0.85) }
}

/** Ajusta o canvas ao tamanho na tela e devolve o contexto em pixels CSS. */
export function prepareCanvas(canvas: HTMLCanvasElement): { context: CanvasRenderingContext2D; width: number; height: number } | null {
  const context = canvas.getContext('2d')
  const { clientWidth: width, clientHeight: height } = canvas
  if (!context || !width || !height) return null
  const ratio = window.devicePixelRatio
  const [realWidth, realHeight] = [Math.round(width * ratio), Math.round(height * ratio)]
  if (canvas.width !== realWidth) canvas.width = realWidth
  if (canvas.height !== realHeight) canvas.height = realHeight
  context.setTransform(ratio, 0, 0, ratio, 0, 0)
  context.clearRect(0, 0, width, height)
  return { context, width, height }
}

const LINE_GROWTH = 60

/** Uma linha por capítulo. Com `focus`, só as da mesma obra continuam acesas. */
export function paintLines(context: CanvasRenderingContext2D, story: RetrospectiveStory, colors: readonly string[], area: { x: number; y: number; width: number; height: number }, progress: number, focus?: number): void {
  const focusWork = focus === undefined ? null : story.lines[focus].work
  story.lines.forEach(({ work }, index) => {
    const grown = Math.min(1, (progress * (story.chapters + LINE_GROWTH) - index) / LINE_GROWTH)
    if (grown <= 0) return
    const height = area.height * (1 - (1 - grown) ** 3)
    const { x, step } = linePosition(story, index, area.width)
    context.globalAlpha = focusWork === null || focusWork === work ? 1 : 0.2
    context.fillStyle = index === focus ? '#fff' : colors[work]
    context.fillRect(area.x + x, area.y + area.height - height, Math.max(1, step * 0.8), height)
  })
  context.globalAlpha = 1
}

export interface FaceState {
  /** Quanto dos anéis já apareceu. */
  grow: number
  /** 0 fechado, 1 aberto. */
  open: number
  /** Direção do olhar, de -1 a 1 em cada eixo. */
  look: readonly [number, number]
}
export const AWAKE: FaceState = { grow: 1, open: 1, look: [0, 0] }

const FULL_TURN = Math.PI * 2

/** Rosto do perfil: um olho mostra as horas do dia, o outro, as obras. */
export function paintFace(context: CanvasRenderingContext2D, story: RetrospectiveStory, colors: readonly string[], center: { x: number; y: number }, radius: number, { grow, open, look }: FaceState = AWAKE): void {
  const { animal } = story.profile
  const distance = radius * 1.14
  const busiest = Math.max(...story.hours)
  context.save()
  context.translate(center.x, center.y)
  context.lineCap = 'round'
  context.lineJoin = 'round'
  if (animal === 'cat') paintCatEars(context, radius)
  if (animal === 'rooster') paintComb(context, radius)

  for (const side of [-1, 1]) {
    context.save()
    context.translate(side * distance, 0)
    context.lineCap = 'butt'
    context.lineWidth = radius * 0.4
    if (side < 0) {
      context.strokeStyle = '#1c2c4d'
      context.beginPath()
      context.arc(0, 0, radius * 0.77, 0, FULL_TURN)
      context.stroke()
      story.hours.forEach((chapters, hour) => {
        context.save()
        context.rotate(hour / 24 * FULL_TURN - Math.PI / 2)
        context.fillStyle = story.period.hours.includes(hour) ? '#f3cf7f' : '#56709f'
        context.beginPath()
        context.roundRect(radius * 0.57, -radius * 0.048, (0.05 + chapters / busiest * 0.35) * radius * grow, radius * 0.096, radius * 0.03)
        context.fill()
        context.restore()
      })
    } else {
      const gap = Math.min(0.018, FULL_TURN / story.works.length * 0.15)
      let angle = -Math.PI / 2
      for (const [work, { chapters }] of [...story.works.entries()].sort((left, right) => right[1].chapters - left[1].chapters)) {
        const size = chapters / story.chapters * FULL_TURN * grow
        context.strokeStyle = colors[work]
        context.beginPath()
        context.arc(0, 0, radius * 0.77, angle + gap / 2, angle + Math.max(gap, size - gap / 2))
        context.stroke()
        angle += size
      }
    }

    context.beginPath()
    context.ellipse(0, 0, radius * 0.5, Math.max(0.5, radius * 0.5 * open), 0, 0, FULL_TURN)
    context.fillStyle = '#e9c774'
    context.fill()
    context.clip()
    const [x, y] = [look[0] * radius * 0.15, look[1] * radius * 0.15]
    context.fillStyle = '#070b15'
    context.beginPath()
    context.ellipse(x, y, radius * (animal === 'cat' ? 0.15 : 0.31), radius * (animal === 'cat' ? 0.4 : 0.31), 0, 0, FULL_TURN)
    context.fill()
    context.fillStyle = IVORY
    context.beginPath()
    context.arc(x - radius * 0.1, y - radius * 0.12, radius * 0.075, 0, FULL_TURN)
    context.fill()
    context.restore()
    if (open < 0.12) strokeLine(context, '#e9c774', radius * 0.05, [side * distance - radius * 0.48, 0], [side * distance + radius * 0.48, 0])
  }

  if (animal === 'cat') paintCatMuzzle(context, radius)
  else {
    paintBeak(context, radius, animal === 'rooster')
    if (animal === 'owl') for (const side of [-1, 1]) {
      context.strokeStyle = CHAMPAGNE
      context.lineWidth = radius * 0.12
      context.beginPath()
      context.moveTo(side * radius * 0.12, -radius * 0.6)
      context.quadraticCurveTo(side * radius * 0.75, -radius * 1.12, side * radius * 2, -radius * 1.36)
      context.stroke()
    }
  }
  context.restore()
}

function strokeLine(context: CanvasRenderingContext2D, color: string, width: number, from: readonly [number, number], to: readonly [number, number]): void {
  context.strokeStyle = color
  context.lineWidth = width
  context.lineCap = 'round'
  context.beginPath()
  context.moveTo(...from)
  context.lineTo(...to)
  context.stroke()
}

function fillShape(context: CanvasRenderingContext2D, color: string, outline: number, points: ReadonlyArray<readonly [number, number]>): void {
  context.fillStyle = context.strokeStyle = color
  context.lineWidth = outline
  context.beginPath()
  for (const point of points) context.lineTo(...point)
  context.closePath()
  context.fill()
  context.stroke()
}

function paintBeak(context: CanvasRenderingContext2D, r: number, rooster: boolean): void {
  if (rooster) for (const side of [-1, 1]) {
    context.fillStyle = '#dc6358'
    context.beginPath()
    context.ellipse(side * r * 0.12, r * 0.92, r * 0.12, r * 0.2, side * -0.12, 0, FULL_TURN)
    context.fill()
  }
  fillShape(context, CHAMPAGNE, r * 0.07, [[-r * 0.13, r * 0.42], [r * 0.13, r * 0.42], [0, r * 0.78]])
}

function paintComb(context: CanvasRenderingContext2D, r: number): void {
  context.fillStyle = '#dc6358'
  for (const [x, y, size] of [[-0.34, -0.98, 0.24], [0, -1.12, 0.3], [0.34, -0.98, 0.24]]) {
    context.beginPath()
    context.ellipse(x * r, y * r, size * r * 0.86, size * r * 1.15, x * 0.7, 0, FULL_TURN)
    context.fill()
  }
  context.beginPath()
  context.roundRect(-r * 0.48, -r * 0.94, r * 0.96, r * 0.34, r * 0.16)
  context.fill()
}

function paintCatEars(context: CanvasRenderingContext2D, r: number): void {
  for (const side of [-1, 1]) {
    fillShape(context, CHAMPAGNE, r * 0.1, [[side * r * 0.62, -r * 0.98], [side * r * 1.86, -r * 0.8], [side * r * 1.72, -r * 1.42]])
    fillShape(context, '#8c6f4a', r * 0.04, [[side * r * 1.02, -r * 1.0], [side * r * 1.72, -r * 0.92], [side * r * 1.64, -r * 1.24]])
  }
}

function paintCatMuzzle(context: CanvasRenderingContext2D, r: number): void {
  fillShape(context, '#dc8f86', r * 0.06, [[-r * 0.1, r * 0.52], [r * 0.1, r * 0.52], [0, r * 0.64]])
  for (const side of [-1, 1]) {
    context.strokeStyle = CHAMPAGNE
    context.lineWidth = r * 0.045
    context.beginPath()
    context.moveTo(0, r * 0.68)
    context.quadraticCurveTo(side * r * 0.03, r * 0.88, side * r * 0.22, r * 0.84)
    context.stroke()
  }
}

/** Pôster 3:4 para salvar e compartilhar. */
export function paintPoster(canvas: HTMLCanvasElement, story: RetrospectiveStory, art: RetrospectiveArt): void {
  const context = canvas.getContext('2d')
  if (!context) return
  const { width: W, height: H } = canvas
  const margin = 72
  const inner = W - margin * 2
  const ground = context.createRadialGradient(W / 2, 330, 60, W / 2, 330, 900)
  ground.addColorStop(0, '#1d2d4c')
  ground.addColorStop(1, '#090d15')
  context.fillStyle = ground
  context.fillRect(0, 0, W, H)

  const cell = inner / DIGIT_COLUMNS
  const mosaic = openingCovers(story)
  yearCells(story.year).forEach(({ x, y }, index) => {
    context.drawImage(art.covers.get(mosaic[index % mosaic.length])!, margin + x * cell, margin + y * cell * 1.5, cell - 4, cell * 1.5 - 4)
  })

  const setFont = (size: number, weight: number, spacing = -0.03) => {
    context.font = `${weight} ${size}px ${FONT}`
    context.letterSpacing = `${(spacing * size).toFixed(2)}px`
  }
  const write = (value: string, x: number, y: number, size: number, weight: number, color: string, spacing?: number, align: CanvasTextAlign = 'left') => {
    setFont(size, weight, spacing)
    context.fillStyle = color
    context.textAlign = align
    context.fillText(value, x, y)
  }
  const fitSize = (value: string, max: number, size: number) => {
    setFont(size, 650)
    return Math.min(size, size * max / context.measureText(value).width)
  }

  paintFace(context, story, art.colors, { x: margin + 126, y: 712 }, 57)
  const nameSize = Math.min(...story.profile.name.map((line) => fitSize(line, inner - 300, 80)))
  story.profile.name.forEach((line, index) => write(line, margin + 292, 700 + index * nameSize, nameSize, 650, IVORY))

  write(story.chapters.toLocaleString('pt-BR'), margin - 6, 952, 150, 700, IVORY, -0.05)
  write(`capítulos em ${pluralize(story.works.length, 'obra', 'obras')}`, margin, 1000, 34, 500, SOFT, -0.01)
  const [favorite] = story.favorites
  const column = margin + inner / 3 * 2
  const coverWidth = 104
  const coverX = column - coverWidth - 80
  context.drawImage(art.covers.get(favorite.id)!, coverX, 844, coverWidth, coverWidth * 1.5)
  write('Obra do ano', coverX + coverWidth + 26, 870, 27, 500, CHAMPAGNE, 0)
  setFont(36, 650)
  wrapText(context, favorite.title, W - margin - coverX - coverWidth - 26, 3).forEach((line, index) => write(line, coverX + coverWidth + 26, 910 + index * 40, 36, 650, IVORY))

  const busiestMonth = busiest(story)
  const facts: Array<[string, string]> = [
    story.word ? ['Palavra do ano', story.word.text] : ['Dias de leitura', String(story.days)],
    [story.period.label, pluralize(story.period.chapters, 'capítulo', 'capítulos')],
    story.months.length > 1 ? ['Maior mês', capitalize(busiestMonth.name)] : ['Maior dia', story.bestDay.label]
  ]
  facts.forEach(([label, value], index) => {
    const x = margin + index * inner / 3
    write(label, x, 1072, 27, 500, CHAMPAGNE, 0)
    write(value, x, 1124, fitSize(value, inner / 3 - 24, 46), 650, IVORY)
  })
  paintLines(context, story, art.colors, { x: 0, y: 1172, width: W, height: 146 }, 1)

  context.save()
  context.translate(margin - 14, 1342)
  context.scale(0.07, 0.07)
  context.strokeStyle = '#f3e8c9'
  context.lineWidth = 70
  context.lineCap = 'round'
  context.stroke(new Path2D('M364 715L512 317M660 715L512 317'))
  context.fillStyle = IVORY
  context.beginPath()
  context.arc(512, 211, 24, 0, FULL_TURN)
  context.fill()
  context.restore()
  context.font = '400 38px Georgia, serif'
  context.letterSpacing = '1px'
  context.textAlign = 'left'
  context.fillStyle = IVORY
  context.fillText('Auri', margin + 54, 1390)
  write(story.span, W - margin, 1388, 25, 500, SOFT, 0, 'right')
}

export function busiest(story: RetrospectiveStory): RetrospectiveStory['months'][number] {
  return story.months.reduce((best, next) => next.chapters > best.chapters ? next : best)
}

/** Capas em ordem embaralhada, mas sempre a mesma: a abertura e o pôster mostram o mesmo mosaico. */
export function openingCovers(story: Pick<RetrospectiveStory, 'coverIds'>): string[] {
  const ids = [...story.coverIds]
  let seed = 11
  for (let last = ids.length - 1; last > 0; last -= 1) {
    seed = seed * 16_807 % 2_147_483_647
    const other = seed % (last + 1)
    ;[ids[last], ids[other]] = [ids[other], ids[last]]
  }
  return ids
}

function wrapText(context: CanvasRenderingContext2D, value: string, maxWidth: number, maxLines: number): string[] {
  const lines: string[] = []
  for (const word of value.split(' ')) {
    const joined = lines.length ? `${lines[lines.length - 1]} ${word}` : word
    if (lines.length && context.measureText(joined).width <= maxWidth) lines[lines.length - 1] = joined
    else lines.push(word)
  }
  if (lines.length <= maxLines) return lines
  let last = lines[maxLines - 1]
  while (last && context.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1).trimEnd()
  return [...lines.slice(0, maxLines - 1), `${last}…`]
}
