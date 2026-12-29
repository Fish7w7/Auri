import { describe, expect, it } from 'vitest'
import { cleanSavedWorkTitle, comparablePageTitles, preferredHumanPageTitle } from '@shared/utils/normalize-work-title'

describe('títulos humanos de página', () => {
  it('separa sanitização de exibição da normalização para comparação', () => {
    const input = {
      title: 'O Retorno do Cão de Caça dos Baskerville - Ler Online Grátis | MangáD...',
      siteName: 'MangáD'
    }
    expect(preferredHumanPageTitle(input)).toBe('O Retorno do Cão de Caça dos Baskerville')
    expect(comparablePageTitles(input)).toContain('o retorno do cao de caca dos baskerville')
  })

  it('não remove Online sem um padrão estrutural confiável', () => {
    expect(preferredHumanPageTitle({ title: 'Love Online', siteName: 'Reader' })).toBe('Love Online')
    expect(preferredHumanPageTitle({ title: 'Online Game', siteName: 'Reader' })).toBe('Online Game')
  })

  it.each([
    ['O Conto do Erudito - Capítulo 162 | ToonLivre', 'O Conto do Erudito'],
    ['Retorno de 10.000x: Irmã Sênior, Por Favor, Comporte-se! - Capítulo 37 | ToonLivre', 'Retorno de 10.000x: Irmã Sênior, Por Favor, Comporte-se!'],
    ['O Psicopata Recupera Sua Sanidade| ToonLivre', 'O Psicopata Recupera Sua Sanidade'],
    ['Eu, o Lorde Demônio, Estou Sendo Alvo das Minhas Discípulas - Capítul… | ToonLivre', 'Eu, o Lorde Demônio, Estou Sendo Alvo das Minhas Discípulas'],
    ['O Alquimista Maligno Não Consegue Lidar com Seu Próprio Experimento -… | ToonLivre', 'O Alquimista Maligno Não Consegue Lidar com Seu Próprio Experimento'],
    ['Reverendo da Insanidade (2025) | ToonLivre', 'Reverendo da Insanidade (2025)'],
    ['Um Nome Longo - Parte do Subtít… | ToonLivre', 'Um Nome Longo - Parte do Subtít…']
  ])('limpa o título da aba: %s', (title, expected) => {
    expect(preferredHumanPageTitle({ title, siteName: 'ToonLivre' })).toBe(expected)
    expect(cleanSavedWorkTitle(title, [{ name: 'ToonLivre', domain: 'toonlivre.net' }])).toBe(expected)
  })

  it('não corta palavras que terminam em cap', () => {
    expect(preferredHumanPageTitle({ title: 'Handicap 5', siteName: 'Reader' })).toBe('Handicap 5')
  })

  it('só altera um título salvo com evidência de página', () => {
    const sources = [{ name: null, domain: 'toonlivre.net' }]
    expect(cleanSavedWorkTitle('Obra - Capítulo 12', sources)).toBe('Obra')
    expect(cleanSavedWorkTitle('Obra | ToonLivre', sources)).toBe('Obra')
    for (const title of ['It: Chapter 2', 'Final Chapter 2', 'Obra | Outro Site', 'Obra - Parte 2']) {
      expect(cleanSavedWorkTitle(title, sources)).toBe(title)
    }
    expect(cleanSavedWorkTitle('Obra - Capítulo 12 | ToonLivre', [])).toBe('Obra - Capítulo 12 | ToonLivre')
  })
})
