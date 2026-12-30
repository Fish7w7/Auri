import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { AMBIENCE_LUMINANCE, balanceAmbience, relativeLuminance } from '@renderer/lib/cover-ambience'

const image = (...colors: Array<[number, number, number]>) => new Uint8ClampedArray(colors.flatMap((color) => [...color, 255]))
const brightest = (pixels: Uint8ClampedArray) => Math.max(...Array.from({ length: pixels.length / 4 }, (_, index) => relativeLuminance(pixels[index * 4], pixels[index * 4 + 1], pixels[index * 4 + 2])))

describe('fundo com as cores da capa', () => {
  it('nunca passa do brilho que mantém o texto legível', () => {
    for (const pixels of [
      image([255, 255, 255], [250, 240, 230], [255, 200, 220]),
      image(...Array.from({ length: 19 }, (): [number, number, number] => [10, 12, 30]), [255, 255, 255]),
      image([255, 0, 0], [0, 255, 0], [0, 0, 255])
    ]) {
      balanceAmbience(pixels)
      expect(brightest(pixels)).toBeLessThanOrEqual(AMBIENCE_LUMINANCE)
    }
    const css = readFileSync(join(process.cwd(), 'src/renderer/src/styles/global.css'), 'utf8')
    for (const token of ['text-primary', 'text-secondary', 'brand-champagne']) {
      const [red, green, blue] = css.match(new RegExp(`--${token}:\\s*#([0-9a-f]{6})`, 'i'))![1].match(/../g)!.map((value) => Number.parseInt(value, 16))
      expect((relativeLuminance(red, green, blue) + 0.05) / (AMBIENCE_LUMINANCE + 0.05)).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('realça capas escuras sem inventar cor nas quase pretas', () => {
    const dark = image([60, 20, 30], [50, 18, 28])
    const before = brightest(dark)
    balanceAmbience(dark)
    expect(brightest(dark)).toBeGreaterThan(before * 2)
    expect(dark[0]).toBeGreaterThan(dark[1])
    const black = image([2, 2, 2], [0, 0, 0])
    balanceAmbience(black)
    expect(brightest(black)).toBeLessThan(0.002)
  })

  it('puxa brancos e cinzas para o azul do app', () => {
    const pixels = image([235, 235, 235], [120, 120, 120])
    balanceAmbience(pixels)
    expect(pixels[2]).toBeGreaterThan(pixels[1])
    expect(pixels[1]).toBeGreaterThan(pixels[0])
    expect(brightest(pixels)).toBeLessThanOrEqual(AMBIENCE_LUMINANCE)
  })

  it('mantém o matiz e a opacidade', () => {
    const pixels = image([240, 120, 60])
    balanceAmbience(pixels)
    expect(pixels[0]).toBeGreaterThan(pixels[1])
    expect(pixels[1]).toBeGreaterThan(pixels[2])
    expect(pixels[3]).toBe(255)
  })
})
