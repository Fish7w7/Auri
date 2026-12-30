import { afterEach, describe, expect, it } from 'vitest'
import { ProgressService } from '@main/services/progress-service'
import { groupHistoryBursts } from '@shared/progress-burst'
import type { ReadingHistory } from '@shared/types/domain'
import { createDomainFixture, createMinimalWork } from '../fixtures/domain-fixture'

let fixture: ReturnType<typeof createDomainFixture> | undefined
afterEach(() => { fixture?.db.close(); fixture = undefined })

function setup() {
  fixture = createDomainFixture()
  const { db, repositories } = fixture
  let now = Date.parse('2026-12-29T22:00:00.000Z')
  const progress = new ProgressService(db, repositories.works, repositories.history, repositories.sources, () => new Date(now).toISOString())
  const work = createMinimalWork(fixture, 'Obra', '174')
  const click = (seconds = 1) => {
    now += seconds * 1000
    const result = progress.incrementProgress({ workId: work.id })
    if (!result.applied) throw new Error('O avanço deveria ter sido aplicado.')
    return result
  }
  const wait = (seconds: number) => { now += seconds * 1000 }
  const updates = () => repositories.history.listByWork(work.id).filter(({ eventType }) => eventType !== 'initial_progress')
  return { progress, work, click, wait, updates, repositories, services: fixture.services }
}
const range = ({ oldChapter, newChapter }: ReadingHistory) => `${oldChapter?.label}-${newChapter?.label}`

describe('cliques seguidos em +1', () => {
  it('viram um registro só, com um Desfazer que volta ao começo', () => {
    const { progress, work, click, updates, repositories } = setup()
    const first = click()
    for (let index = 0; index < 38; index += 1) click(index % 2)
    expect(updates().map(range)).toEqual(['174-213'])
    expect(updates()[0].id).toBe(first.history.id)
    expect(repositories.works.findById(work.id)).toMatchObject({ lastReadChapter: { label: '213', number: 213 }, lastReadAt: updates()[0].occurredAt })

    progress.undoProgressChange({ historyId: first.history.id })
    expect(progress.getProgress({ workId: work.id }).chapter).toEqual({ label: '174', number: 174 })
    // Depois de desfazer, um novo clique começa outro registro.
    click()
    expect(updates().map(range)).toEqual(['174-175', '213-174', '174-213'])
  })

  it('separam quando passa tempo demais entre um e outro', () => {
    const { click, updates } = setup()
    click()
    click(10)
    click(11)
    expect(updates().map(range)).toEqual(['176-177', '174-176'])
  })

  it('não se misturam com outras formas de mudar o progresso', () => {
    const { progress, work, click, wait, updates } = setup()
    progress.updateProgress({ workId: work.id, chapterLabel: '175' })
    click()
    wait(1)
    progress.updateProgress({ workId: work.id, chapterLabel: '177' })
    click()
    progress.decrementProgress({ workId: work.id })
    click()
    wait(1)
    progress.incrementProgress({ workId: work.id, note: 'com nota' })
    expect(updates().map(range)).toEqual(['178-179', '177-178', '178-177', '177-178', '176-177', '175-176', '174-175'])
  })

  it('respeitam a fonte e cada obra em separado', () => {
    const { progress, work, click, updates, services, repositories } = setup()
    const other = createMinimalWork(fixture!, 'Outra', '5')
    click()
    progress.incrementProgress({ workId: other.id })
    click()
    expect(updates().map(range)).toEqual(['174-176'])
    const source = services.sources.createSource({ workId: work.id, domain: 'fonte.example' })
    progress.incrementProgress({ workId: work.id, sourceId: source.id })
    expect(updates().map(range).sort()).toEqual(['174-176', '176-177'])
    expect(repositories.history.listByWork(other.id).filter(({ eventType }) => eventType === 'progress_update').map(range)).toEqual(['5-6'])
  })
})

describe('registros antigos no histórico', () => {
  const event = (second: number, from: number, extra: Partial<ReadingHistory> = {}): ReadingHistory => ({
    id: `e${from}`, workId: 'w', sourceId: null, eventType: 'progress_update',
    oldChapter: { label: String(from), number: from }, newChapter: { label: String(from + 1), number: from + 1 },
    sourceNameSnapshot: null, sourceDomainSnapshot: null, note: null, revertsHistoryId: null,
    occurredAt: new Date(Date.UTC(2026, 10, 22, 21, 25, second)).toISOString(), createdAt: '', ...extra
  })

  it('aparecem juntos, mas o mais recente continua separado para poder ser desfeito', () => {
    const clicks = Array.from({ length: 38 }, (_, index) => event(4 + Math.floor(index / 30), 174 + index)).reverse()
    const latest = event(4 + 95, 212)
    const history = [latest, ...clicks]
    expect(groupHistoryBursts(history).map(range)).toEqual(['212-213', '174-212'])
    expect(groupHistoryBursts(clicks).map(range)).toEqual(['211-212', '174-211'])
    expect(history).toHaveLength(39)
  })

  it('não juntam leituras espaçadas, notas, fontes diferentes nem o que foi desfeito', () => {
    const history = [event(59, 20), event(50, 14), event(35, 13), event(34, 12, { note: 'parei no meio' }), event(33, 11), event(32, 10, { sourceId: 's' }), event(31, 9, { eventType: 'undo' })]
    expect(groupHistoryBursts(history)).toEqual(history)
    expect(groupHistoryBursts([])).toEqual([])
  })
})
