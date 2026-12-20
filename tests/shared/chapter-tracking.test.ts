import { describe, expect, it } from 'vitest'
import { countPendingChapters, hasAccumulatedChapters, type ChapterTracking, type PublishedChapter } from '@shared/chapter-tracking'
import { normalizeChapterInput } from '@shared/utils/normalize-chapter'

const list = (...labels: string[]): PublishedChapter[] => labels.map((raw, index) => ({
  ...normalizeChapterInput(raw), url: `https://leitor.example/obra/${raw}#${index}`
}))
const at = (label: string) => normalizeChapterInput(label)

describe('contagem de capítulos pendentes', () => {
  it('conta as entradas posteriores ao progresso e guarda a primeira, em qualquer ordem', () => {
    const chapters = list('39', '40', '41', '42', '43', '44', '45')
    const expected = { kind: 'pending', count: 5, atLeast: false, next: { label: '41', url: 'https://leitor.example/obra/41#2' } }
    expect(countPendingChapters(at('40'), chapters)).toEqual(expected)
    expect(countPendingChapters(at('40'), [...chapters].reverse())).toEqual(expected)
  })

  it('não calcula pela diferença: 41, 42 e 45 são três capítulos, mesmo com duplicatas e zeros à esquerda', () => {
    expect(countPendingChapters(at('40'), list('045', '45', '42', '41', '041'))).toMatchObject({ count: 3, next: { label: '41' } })
  })

  it('inclui decimais e continua a partir de um progresso decimal', () => {
    expect(countPendingChapters(at('40'), list('40', '40.5', '41'))).toMatchObject({ count: 2, next: { label: '40.5' } })
    expect(countPendingChapters(at('40.5'), list('40', '40.5', '41'))).toMatchObject({ count: 1, next: { label: '41' } })
  })

  it('trata entradas sem número como mínimo, sem abrir nem contar o especial', () => {
    expect(countPendingChapters(at('40'), list('Extra', '41', '42'))).toMatchObject({ count: 2, atLeast: true, next: { label: '41' } })
    expect(countPendingChapters(at('40'), list('Extra', '40'))).toEqual({ kind: 'up_to_date', unnumbered: 1 })
  })

  it('não inventa pendência sem progresso comparável', () => {
    expect(countPendingChapters(null, list('1', '2', '02', 'Extra'))).toEqual({ kind: 'no_progress', available: 3 })
    expect(countPendingChapters(at('Epílogo'), list('1', '2'))).toEqual({ kind: 'unknown' })
  })

  it('destaca a partir de exatamente cinco', () => {
    const tracking = (...labels: string[]) => ({ pending: countPendingChapters(at('40'), list(...labels)) }) as ChapterTracking
    expect(hasAccumulatedChapters(tracking('41', '42', '43', '44'))).toBe(false)
    expect(hasAccumulatedChapters(tracking('41', '42', '43', '44', '45'))).toBe(true)
    expect(hasAccumulatedChapters(undefined)).toBe(false)
  })
})
