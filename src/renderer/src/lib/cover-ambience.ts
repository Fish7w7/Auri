import { createCanvas } from './canvas'

/** Luminância máxima do fundo: acima dela o texto secundário perderia o contraste de 4,5:1. */
export const AMBIENCE_LUMINANCE = 0.075
/** Capas escuras são realçadas até este limite, para não amplificar ruído em capas quase pretas. */
const MAX_GAIN = 3
/** Azul do Auri em luz linear, com luminância 1: tinge os cinzas sem clarear nem escurecer. */
const NEUTRAL_TINT = [0.6, 1.02, 1.98] as const
const WIDTH = 96
const HEIGHT = 64

const toLinear = (value: number) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
const toEncoded = (value: number) => value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055

export function relativeLuminance(red: number, green: number, blue: number): number {
  return 0.2126 * toLinear(red / 255) + 0.7152 * toLinear(green / 255) + 0.0722 * toLinear(blue / 255)
}

/**
 * Leva as cores da capa a um brilho parecido em todas as obras. Cores vivas mantêm o matiz; cinzas e
 * brancos, que virariam um fundo sujo, puxam para o azul do Auri. Altera `pixels` (RGBA).
 */
export function balanceAmbience(pixels: Uint8ClampedArray): void {
  const luminances: number[] = []
  for (let index = 0; index < pixels.length; index += 4) luminances.push(relativeLuminance(pixels[index], pixels[index + 1], pixels[index + 2]))
  const bright = [...luminances].sort((left, right) => left - right)[Math.floor(luminances.length * 0.9)] ?? 0
  const gain = Math.min(MAX_GAIN, AMBIENCE_LUMINANCE / Math.max(bright, 0.001))
  luminances.forEach((luminance, position) => {
    const scale = Math.min(gain, AMBIENCE_LUMINANCE / Math.max(luminance, 0.001))
    const offset = position * 4
    const color = [pixels[offset], pixels[offset + 1], pixels[offset + 2]]
    const strongest = Math.max(...color)
    const saturation = strongest ? (strongest - Math.min(...color)) / strongest : 0
    const tint = Math.max(0, 1 - saturation * 2.5) * 0.8
    color.forEach((value, channel) => {
      const linear = (toLinear(value / 255) * (1 - tint) + luminance * NEUTRAL_TINT[channel] * tint) * scale
      // Arredondar para baixo mantém o teto.
      pixels[offset + channel] = Math.floor(Math.min(1, toEncoded(linear)) * 255)
    })
  })
}

/** Imagem pequena e já desfocada: o CSS só a estica, sem filtro para recalcular durante a rolagem. */
export function createAmbience(cover: HTMLImageElement): string {
  const { canvas, context } = createCanvas(WIDTH, HEIGHT)
  context.filter = 'blur(9px) saturate(1.5)'
  // A sobra evita que as bordas desfocadas fiquem transparentes.
  context.drawImage(cover, -WIDTH * 0.15, -HEIGHT * 0.15, WIDTH * 1.3, HEIGHT * 1.3)
  const image = context.getImageData(0, 0, WIDTH, HEIGHT)
  balanceAmbience(image.data)
  context.putImageData(image, 0, 0)
  return canvas.toDataURL('image/png')
}
