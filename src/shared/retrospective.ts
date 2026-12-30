const SEASON_START_DAY = 15

/** De 15 de dezembro a 31 de janeiro, o ano que está terminando ou acabou de terminar. */
export function retrospectiveSeason(now: Date): number | null {
  if (now.getMonth() === 11 && now.getDate() >= SEASON_START_DAY) return now.getFullYear()
  return now.getMonth() === 0 ? now.getFullYear() - 1 : null
}

/** Um ano ainda no começo não tem o que contar; os que já terminaram ficam sempre disponíveis. */
export function isRetrospectiveOpen(year: number, now: Date): boolean {
  return year < now.getFullYear() || retrospectiveSeason(now) === year
}
