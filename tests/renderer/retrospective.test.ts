import { describe, expect, it } from 'vitest'
import type { ReadingRetrospective } from '@shared/contracts'
import { currentNavigationPath, parseRoute } from '@renderer/app/navigation'
import { pluralize } from '@renderer/lib/format'
import { describeDay, lineAt, linePosition, tellRetrospective, yearCells } from '@renderer/lib/retrospective'
import { openingCovers, vividColor } from '@renderer/lib/retrospective-art'

type Entry = [title: string, day: string, hour: number, chapters: number]
function retrospective(entries: Entry[]): ReadingRetrospective {
  const titles = [...new Set(entries.map(([title]) => title))]
  const works = titles.map((title) => {
    const own = entries.filter((entry) => entry[0] === title)
    return { id: title, title, chapters: own.reduce((sum, entry) => sum + entry[3], 0), days: new Set(own.map((entry) => entry[1])).size }
  })
  return {
    year: 2026, works, chapters: works.reduce((sum, work) => sum + work.chapters, 0), adjustments: { chapters: 0, count: 0 }, coverWorks: works,
    sessions: entries.map(([title, day, hour, chapters]) => ({ work: titles.indexOf(title), day, hour, chapters, firstChapter: 1 }))
  }
}

const night: Entry[] = [
  ['O Rei Demônio', '2026-08-19', 23, 10], ['Caçador de Demônios', '2026-08-20', 0, 8], ['O Rei Demônio', '2026-09-02', 1, 6],
  ['Demônio Celestial', '2026-11-08', 21, 9], ['Vida de Vilão', '2026-11-08', 15, 4], ['Dois Vilões', '2026-12-28', 23, 3]
]

describe('história da retrospectiva', () => {
  it('monta meses, horários, favorita e palavra do ano', () => {
    const story = tellRetrospective(retrospective(night))
    expect(story.span).toBe('De 19 de agosto a 28 de dezembro')
    expect(story.months.map(({ name, chapters, from }) => [name, chapters, from])).toEqual([['agosto', 18, 0], ['setembro', 6, 18], ['novembro', 13, 24], ['dezembro', 3, 37]])
    expect(story.lines).toHaveLength(story.chapters)
    expect(story.bestDay).toEqual({ label: '8 de novembro', chapters: 13, works: 2 })
    expect(story.favorites[0]).toMatchObject({ title: 'O Rei Demônio', chapters: 16, days: 2 })
    expect(story.favoriteLeadsDays).toBe(true)
    expect(story.word).toMatchObject({ text: 'Demônio', works: [0, 1, 2], second: { text: 'Vilão', count: 2 } })
    expect(story.period).toMatchObject({ chapters: 27, headline: 'Mais da metade do seu ano aconteceu depois das 23h' })
    expect(story.scenes).toEqual(['opening', 'chapters', 'favorite', 'word', 'hours', 'months', 'profile', 'poster'])
  })

  it('pula as cenas sem dados para contar', () => {
    const story = tellRetrospective(retrospective([['Alfa', '2026-05-01', 13, 12], ['Beta', '2026-05-02', 14, 12], ['Gama', '2026-05-03', 19, 12]]))
    expect(story.word).toBeNull()
    expect(story.scenes).toEqual(['opening', 'chapters', 'hours', 'profile', 'poster'])
  })

  it('escolhe o perfil pelo horário e pela concentração nas obras', () => {
    const profile = (entries: Entry[]) => tellRetrospective(retrospective(entries)).profile
    expect(profile(night)).toMatchObject({ animal: 'owl', name: ['Coruja', 'de uma obra só'] })
    expect(profile(night.map(([title, day, , chapters]) => [title, day, 8, chapters]))).toMatchObject({ animal: 'rooster' })
    const spread = Array.from({ length: 20 }, (_, index): Entry => [`Obra ${index}`, '2026-06-10', [9, 14, 20, 23][index % 4], 5])
    expect(profile(spread)).toMatchObject({ animal: 'cat', name: ['Gato', 'de muitos mundos'] })
    expect(profile([...spread, ['Preferida', '2026-06-11', 15, 40]]).name[1]).toBe('de poucas e boas')
  })

  it('não promete que a favorita teve mais dias quando houve empate', () => {
    const story = tellRetrospective(retrospective([
      ['Alfa', '2026-05-01', 13, 9], ['Alfa', '2026-05-02', 13, 9], ['Beta', '2026-05-01', 14, 5], ['Beta', '2026-05-03', 14, 5], ['Gama', '2026-05-03', 19, 12]
    ]))
    expect(story.favorites.map(({ title }) => title)).toEqual(['Alfa', 'Beta', 'Gama'])
    expect(story.favoriteLeadsDays).toBe(false)
    expect(story.scenes).toContain('favorite')
  })

  it('o ponteiro encontra a própria linha em qualquer largura', () => {
    const story = tellRetrospective(retrospective(night))
    for (const width of [900, 1280, 1920]) {
      const found = story.lines.map((_, index) => {
        const { x, step } = linePosition(story, index, width)
        return lineAt(story, x + step / 2, width)
      })
      expect(found).toEqual(story.lines.map((_, index) => index))
      expect(lineAt(story, width + 50, width)).toBe(story.chapters - 1)
      expect(lineAt(story, -10, width)).toBe(0)
    }
  })

  it('desenha o ano com capas e mantém o mosaico igual entre a abertura e o pôster', () => {
    expect(yearCells(2026)).toHaveLength(11 + 12 + 11 + 12)
    const story = { coverIds: ['a', 'b', 'c', 'd', 'e'] }
    expect(openingCovers(story)).toEqual(openingCovers(story))
    expect([...openingCovers(story)].sort()).toEqual(story.coverIds)
  })

  it('tira a cor viva da capa e usa um tom neutro nas capas sem cor', () => {
    const pixels = (rgb: number[]) => Array.from({ length: 200 }, () => [...rgb, 255]).flat()
    expect(vividColor(pixels([200, 30, 30]))).toMatch(/^hsl\(0 \d+% 62%\)$/)
    expect(vividColor(pixels([90, 90, 90]))).toBe('hsl(42 18% 74%)')
  })

  it('escreve datas e quantidades em português', () => {
    expect(describeDay('2026-03-01')).toBe('1 de março')
    expect([pluralize(1, 'obra', 'obras'), pluralize(1476, 'capítulo', 'capítulos')]).toEqual(['1 obra', '1.476 capítulos'])
  })
})

describe('rota da retrospectiva', () => {
  it('aceita só um ano válido', () => {
    expect(parseRoute('#/retrospective/2026')).toEqual({ page: 'retrospective', year: 2026 })
    expect(parseRoute('#/retrospective/ontem')).toEqual({ page: 'home' })
    expect(currentNavigationPath('#/retrospective/2026')).toBe('/retrospective/2026')
  })
})
