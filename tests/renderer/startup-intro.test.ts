import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { resolveIntroFilm } from '@renderer/components/shell/StartupIntro'
import { cardPose, INTRO_TIMES, introCard, introLayout, MARK, revealDoor } from '@renderer/components/shell/startup-cinematography'

const stages = [{ width: 1200, height: 742 }, { width: 900, height: 562 }, { width: 3440, height: 1400 }]
const covers = (total: number) => Array.from({ length: total }, (_, index) => `capa-${index}`)
const decode = async () => undefined

describe('escolha da abertura', () => {
  it('usa a completa com capas pares e a curta sem capas suficientes', async () => {
    expect(await resolveIntroFilm(async () => covers(9), decode)).toEqual({ kind: 'full', covers: covers(8) })
    expect(await resolveIntroFilm(async () => covers(5), decode)).toEqual({ kind: 'short', covers: [] })
    expect((await resolveIntroFilm(async () => covers(30), decode)).covers).toHaveLength(14)
  })

  it('descarta capas corrompidas e não quebra se a leitura falhar', async () => {
    const broken = async (cover: string) => { if (cover === 'capa-0') throw new Error('imagem inválida') }
    expect((await resolveIntroFilm(async () => covers(8), broken)).covers).toEqual(covers(7).slice(1))
    expect((await resolveIntroFilm(async () => { throw new Error('ipc') }, decode)).kind).toBe('short')
  })

  it('não segura a abertura esperando capas lentas', async () => {
    vi.useFakeTimers()
    try {
      const film = resolveIntroFilm(() => new Promise(() => undefined), decode, 700)
      await vi.advanceTimersByTimeAsync(700)
      expect((await film).kind).toBe('short')
    } finally { vi.useRealTimers() }
  })
})

describe('cena da abertura', () => {
  it('desenha o mesmo símbolo do ícone oficial', () => {
    const icon = readFileSync('src/renderer/public/auri-icon.svg', 'utf8')
    expect(icon).toContain('M364,715 L512,317 L660,715')
    expect([MARK.left, MARK.right]).toEqual(['M364,715 L512,317', 'M660,715 L512,317'])
    expect(icon).toContain(`stroke-width="${MARK.stroke}"`)
    expect(icon).toContain(`cx="${MARK.dot.cx}" cy="${MARK.dot.cy}" r="${MARK.dot.r}"`)
  })

  it.each(stages)('fecha todas as capas exatamente sobre as hastes em $width × $height', (stage) => {
    const { mark, cardWidth } = introLayout(stage)
    for (let index = 0; index < 14; index += 1) {
      const card = introCard(index, 14)
      const pose = cardPose(card, INTRO_TIMES.full.mark, stage)
      expect(pose.x).toBeCloseTo(card.side * (660 - 512) / 1024 / 2 * mark, 0)
      expect(pose.z).toBeCloseTo(0, 0)
      expect(pose.scaleX * cardWidth).toBeCloseTo(70 / 1024 * mark, 0)
      expect(pose.ink).toBeGreaterThan(0.95)
      expect(cardPose(card, 0, stage).opacity).toBe(0)
      expect(cardPose(card, INTRO_TIMES.full.hold, stage).opacity).toBe(0)
    }
  })

  it.each(stages)('abre a porta a partir do símbolo até descobrir a janela inteira em $width × $height', (stage) => {
    const closed = revealDoor(0, stage)
    expect(closed.left).toBe(closed.right)
    const open = revealDoor(1, stage)
    const halfAtTop = (open.right - open.apexX) * (0 - open.apexY) / (stage.height - open.apexY)
    expect(halfAtTop).toBeGreaterThanOrEqual(stage.width / 2)
  })
})
