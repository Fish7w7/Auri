import { normalizeSearchText } from './utils/normalize-search-text'

/** O AniList responde em inglês e as fontes em português; sem isso, filtros e estatísticas se dividem em dois. */
const PORTUGUESE_GENRES: Record<string, string> = {
  action: 'Ação', adventure: 'Aventura', comedy: 'Comédia', drama: 'Drama', ecchi: 'Ecchi', fantasy: 'Fantasia',
  horror: 'Terror', 'mahou shoujo': 'Garota Mágica', mecha: 'Mecha', music: 'Música', mystery: 'Mistério',
  psychological: 'Psicológico', romance: 'Romance', 'sci fi': 'Ficção Científica', 'slice of life': 'Cotidiano',
  sports: 'Esportes', supernatural: 'Sobrenatural', thriller: 'Suspense', 'martial arts': 'Artes Marciais',
  historical: 'Histórico', 'school life': 'Vida Escolar', tragedy: 'Tragédia'
}

export function portugueseGenre(name: string): string {
  const trimmed = name.replace(/\s+/g, ' ').trim()
  return PORTUGUESE_GENRES[normalizeSearchText(trimmed)] ?? trimmed
}

export function portugueseGenres(names: readonly string[]): string[] {
  const unique = new Map<string, string>()
  for (const name of names) {
    const genre = portugueseGenre(name)
    const key = normalizeSearchText(genre)
    if (key && !unique.has(key)) unique.set(key, genre)
  }
  return [...unique.values()]
}
