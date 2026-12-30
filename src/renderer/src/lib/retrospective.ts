import type { ReadingRetrospective, RetrospectiveWork } from '@shared/contracts'

export type RetrospectiveSceneId = 'opening' | 'chapters' | 'favorite' | 'word' | 'hours' | 'months' | 'profile' | 'poster'
export type RetrospectiveAnimal = 'owl' | 'rooster' | 'cat'

export interface RetrospectiveMonth {
  name: string
  shortName: string
  chapters: number
  /** Posição do primeiro capítulo do mês na linha do ano. */
  from: number
  /** Posições em `works`, da obra mais lida no mês à menos lida. */
  works: number[]
}

interface DayPeriod { hours: number[]; happened: string; range: string; label: string }

export interface RetrospectiveStory {
  year: number
  chapters: number
  works: RetrospectiveWork[]
  adjustments: ReadingRetrospective['adjustments']
  coverIds: string[]
  /** Cada capítulo do ano, em ordem: a obra e onde ele está na sessão de leitura. */
  lines: Array<{ work: number; session: number; offset: number }>
  sessions: ReadingRetrospective['sessions']
  span: string
  days: number
  months: RetrospectiveMonth[]
  hours: number[]
  period: DayPeriod & { chapters: number; headline: string }
  bestDay: { label: string; chapters: number; works: number }
  /** As mais frequentes do ano, da primeira à terceira. */
  favorites: RetrospectiveWork[]
  /** A primeira teve mais dias de leitura que todas as outras. */
  favoriteLeadsDays: boolean
  word: { text: string; works: number[]; second: { text: string; count: number } | null } | null
  profile: { animal: RetrospectiveAnimal; name: [string, string]; topShare: number }
  scenes: RetrospectiveSceneId[]
}

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
const hoursBetween = (from: number, to: number) => Array.from({ length: to - from }, (_, index) => from + index)
const PERIODS = {
  late: { hours: [23, 0, 1, 2], happened: 'aconteceu depois das 23h', range: 'entre 23h e 3h', label: 'Depois das 23h' },
  morning: { hours: hoursBetween(5, 12), happened: 'aconteceu antes do meio-dia', range: 'entre 5h e 12h', label: 'De manhã' },
  afternoon: { hours: hoursBetween(12, 18), happened: 'aconteceu à tarde', range: 'entre 12h e 18h', label: 'À tarde' },
  evening: { hours: hoursBetween(18, 23), happened: 'aconteceu à noite', range: 'entre 18h e 23h', label: 'À noite' }
} satisfies Record<string, DayPeriod>
const PROFILE_SHARE = 0.4
const WORD_MINIMUM_WORKS = 3
const COMMON_WORDS = new Set(`o a os as um uma uns umas de do da dos das e em no na nos nas ao aos que por para pra com sem sob sobre se seu sua seus suas
  meu minha meus minhas eu ele ela eles elas voce nos mais muito toda todo todos todas tudo nao nem ate pelo pela pelos pelas sou ser foi era pode como quando onde
  este esta esse essa isso mas ou ja bem the of and to in on at by is it my me we you he she his her with for from as an be was this that who into`.split(/\s+/))

export function capitalize(text: string): string {
  return text.charAt(0).toLocaleUpperCase('pt-BR') + text.slice(1)
}

/** `2026-11-08` → `8 de novembro`. */
export function describeDay(day: string): string {
  const [, month, date] = day.split('-').map(Number)
  return `${date} de ${MONTHS[month - 1]}`
}

/** Junta singular e plural (`vilão`, `vilões`) sem depender de um dicionário. */
function wordKey(word: string): string {
  return word.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR').replace(/(?:oes|aes)$/, 'ao').replace(/(?<=\p{L}{3})s$/u, '')
}

function findWord(works: readonly RetrospectiveWork[]): RetrospectiveStory['word'] {
  const groups = new Map<string, { forms: Map<string, number>; works: number[]; chapters: number }>()
  works.forEach((work, position) => {
    const seen = new Set<string>()
    for (const form of work.title.match(/\p{L}{3,}/gu) ?? []) {
      const key = wordKey(form)
      const plain = form.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR')
      if (COMMON_WORDS.has(plain) || COMMON_WORDS.has(key) || seen.has(key)) continue
      seen.add(key)
      const group = groups.get(key) ?? { forms: new Map<string, number>(), works: [], chapters: 0 }
      const lower = form.toLocaleLowerCase('pt-BR')
      group.forms.set(lower, (group.forms.get(lower) ?? 0) + 1)
      group.works.push(position)
      group.chapters += work.chapters
      groups.set(key, group)
    }
  })
  const [first, second] = [...groups.values()].sort((left, right) => right.works.length - left.works.length || right.chapters - left.chapters)
  if (!first || first.works.length < WORD_MINIMUM_WORKS) return null
  const text = ({ forms }: typeof first) => capitalize([...forms].sort((left, right) => right[1] - left[1] || left[0].length - right[0].length)[0][0])
  return { text: text(first), works: first.works, second: second && second.works.length > 1 ? { text: text(second), count: second.works.length } : null }
}

function describeShare(share: number): string {
  if (share > 0.5) return 'Mais da metade do seu ano'
  if (share === 0.5) return 'Metade do seu ano'
  if (share >= 0.4) return 'Quase metade do seu ano'
  return share > 1 / 3 ? 'Mais de um terço do seu ano' : 'Boa parte do seu ano'
}

function groupSum<K>(items: ReadonlyArray<{ key: K; chapters: number; work: number }>): Map<K, { chapters: number; works: Map<number, number> }> {
  const groups = new Map<K, { chapters: number; works: Map<number, number> }>()
  for (const { key, chapters, work } of items) {
    const group = groups.get(key) ?? { chapters: 0, works: new Map<number, number>() }
    group.chapters += chapters
    group.works.set(work, (group.works.get(work) ?? 0) + chapters)
    groups.set(key, group)
  }
  return groups
}

export function tellRetrospective(data: ReadingRetrospective): RetrospectiveStory {
  const { year, chapters, works, sessions } = data
  const lines = sessions.flatMap((session, position) => Array.from({ length: session.chapters }, (_, offset) => ({ work: session.work, session: position, offset })))

  const hours = Array<number>(24).fill(0)
  for (const session of sessions) hours[session.hour] += session.chapters
  const inPeriod = (period: DayPeriod) => period.hours.reduce((sum, hour) => sum + hours[hour], 0)
  const share = (period: DayPeriod) => inPeriod(period) / chapters
  const animal: RetrospectiveAnimal = share(PERIODS.late) >= PROFILE_SHARE ? 'owl' : share(PERIODS.morning) >= PROFILE_SHARE ? 'rooster' : 'cat'
  const period = animal === 'owl' ? PERIODS.late : animal === 'rooster' ? PERIODS.morning
    : Object.values(PERIODS).reduce((best, next) => inPeriod(next) > inPeriod(best) ? next : best)

  let from = 0
  const months = [...groupSum(sessions.map((session) => ({ key: Number(session.day.slice(5, 7)) - 1, ...session })))].map(([month, group]) => {
    const item = {
      name: MONTHS[month], shortName: MONTHS[month].slice(0, 3), chapters: group.chapters, from,
      works: [...group.works].sort((left, right) => right[1] - left[1]).map(([work]) => work)
    }
    from += group.chapters
    return item
  })
  const days = groupSum(sessions.map((session) => ({ key: session.day, ...session })))
  const [bestDay, best] = [...days].reduce((top, next) => next[1].chapters > top[1].chapters ? next : top)

  const favorites = [...works].sort((left, right) => right.days - left.days || right.chapters - left.chapters || left.title.localeCompare(right.title, 'pt-BR')).slice(0, 3)
  const topShare = Math.max(...works.map((work) => work.chapters)) / chapters
  const word = findWord(works)
  const scenes: RetrospectiveSceneId[] = ['opening', 'chapters']
  // Sem voltar a uma obra em outro dia, não há favorita para adivinhar.
  if (favorites.length === 3 && favorites[0].days > 1) scenes.push('favorite')
  if (word) scenes.push('word')
  scenes.push('hours')
  if (months.length > 1) scenes.push('months')
  scenes.push('profile', 'poster')

  return {
    year, chapters, works, sessions, lines, hours, months, favorites, word, scenes,
    adjustments: data.adjustments,
    coverIds: data.coverWorks.map(({ id }) => id),
    span: `De ${describeDay(sessions[0].day)} a ${describeDay(sessions[sessions.length - 1].day)}`,
    days: days.size,
    period: { ...period, chapters: inPeriod(period), headline: `${describeShare(share(period))} ${period.happened}` },
    bestDay: { label: describeDay(bestDay), chapters: best.chapters, works: best.works.size },
    favoriteLeadsDays: favorites.length < 2 || favorites[0].days > favorites[1].days,
    profile: {
      animal,
      name: [{ owl: 'Coruja', rooster: 'Galo', cat: 'Gato' }[animal], topShare < 0.15 && works.length >= 15 ? 'de muitos mundos' : topShare >= 0.4 ? 'de uma obra só' : 'de poucas e boas'],
      topShare
    }
  }
}

/** Espaço entre os meses, em pixels. */
const MONTH_GAP = 8

export function linePosition(story: Pick<RetrospectiveStory, 'months' | 'chapters'>, index: number, width: number): { x: number; step: number } {
  const step = (width - MONTH_GAP * (story.months.length - 1)) / story.chapters
  const month = story.months.findLastIndex(({ from }) => from <= index)
  return { x: index * step + month * MONTH_GAP, step }
}

/** Capítulo sob uma posição horizontal; nos vãos entre os meses vale o último do mês anterior. */
export function lineAt(story: Pick<RetrospectiveStory, 'months' | 'chapters'>, x: number, width: number): number {
  const { step } = linePosition(story, 0, width)
  for (let month = story.months.length - 1; month >= 0; month -= 1) {
    const { from, chapters } = story.months[month]
    const index = Math.floor((x - month * MONTH_GAP) / step)
    if (index >= from) return Math.min(index, from + chapters - 1)
  }
  return 0
}

/** Algarismos em uma grade de 3 × 5 capas. */
const DIGITS = ['### #.# #.# #.# ###', '.#. ##. .#. .#. ###', '### ..# ### #.. ###', '### ..# ### ..# ###', '#.# #.# ### ..# ..#', '### #.. ### ..# ###', '### #.. ### #.# ###', '### ..# ..# ..# ..#', '### #.# ### #.# ###', '### #.# ### ..# ###']
export const DIGIT_COLUMNS = 13.2

export function yearCells(year: number): Array<{ x: number; y: number }> {
  return [...String(year)].flatMap((digit, position) => DIGITS[Number(digit)].split(' ')
    .flatMap((row, y) => [...row].flatMap((cell, x) => cell === '#' ? [{ x: position * 3.4 + x, y }] : [])))
}
