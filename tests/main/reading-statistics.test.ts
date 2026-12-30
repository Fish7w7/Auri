import { afterEach, describe, expect, it } from 'vitest'
import { createDomainFixture, createMinimalWork } from '../fixtures/domain-fixture'

const fixtures: Array<ReturnType<typeof createDomainFixture>> = []
function setup() {
  const fixture = createDomainFixture()
  fixtures.push(fixture)
  return fixture
}
afterEach(() => { for (const fixture of fixtures.splice(0)) fixture.db.close() })

describe('estatísticas da biblioteca', () => {
  it('distingue biblioteca vazia de obras sem histórico', () => {
    const fixture = setup()
    const { library, works } = fixture.services
    const now = new Date('2026-08-18T13:00:00.000Z')
    const request = { period: 7, groupBy: 'day' }
    expect(library.getStatistics(request, now)).toMatchObject({
      library: { total: 0 }, activity: { chapters: 0, works: 0, days: 0 }, timeline: [], ranking: []
    })
    works.createWork({ title: 'Planejada', mediaType: 'manga', userStatus: 'want_to_read' })
    expect(library.getStatistics(request, now)).toMatchObject({
      library: { total: 1, notStarted: 1, byMediaType: { manga: 1 } },
      activity: { chapters: 0, works: 0, days: 0 }, timeline: [], ranking: []
    })
  })

  it('conta capítulos lidos, sem acertos, correções nem o que foi desfeito', () => {
    const fixture = setup()
    const { progress, library, works } = fixture.services
    const work = createMinimalWork(fixture, 'Em andamento', '1')
    const paused = works.createWork({ title: 'Pausada', mediaType: 'manga', userStatus: 'paused' })
    const at = (day: number, hour = 20) => new Date(2026, 7, day, hour).toISOString()
    const read = (workId: string, chapterLabel: string, occurredAt: string, extra = {}) => progress.updateProgress({ workId, chapterLabel, occurredAt, confirmSuspicious: true, ...extra })
    read(work.id, '100', at(18))
    read(work.id, '8', at(19), { eventType: 'correction' })
    read(work.id, '12', at(19, 21))
    read(work.id, '15', at(20))
    read(work.id, '15.5', at(20, 22))
    const reverted = read(work.id, '20', at(21))
    if (!reverted.applied) throw Error('Avanço do fixture não persistiu')
    progress.undoProgressChange({ historyId: reverted.history.id })
    // O ponto de partida não é leitura: só o que veio depois dele.
    read(paused.id, '40', at(19))
    read(paused.id, '42', at(20))
    read(paused.id, 'Extra', at(21))

    const now = new Date(2026, 7, 22, 12)
    const all = library.getStatistics({ period: 7, groupBy: 'day' }, now)
    expect(all.library).toMatchObject({ total: 2, inProgress: 2 })
    expect(all.activity).toEqual({ chapters: 10, works: 2, days: 2 })
    expect(all.adjustments).toEqual({ chapters: 99, count: 1 })
    expect(all.ranking).toEqual([
      { workId: work.id, title: 'Em andamento', chapters: 8, days: 2 },
      { workId: paused.id, title: 'Pausada', chapters: 2, days: 1 }
    ])
    expect(all.timeline).toHaveLength(7)
    expect(all.timeline.filter(({ chapters }) => chapters > 0)).toEqual([
      { start: '2026-08-19', chapters: 4, works: 1 }, { start: '2026-08-20', chapters: 6, works: 2 }
    ])

    const onlyReading = library.getStatistics({ period: 7, groupBy: 'week', mediaType: 'manhwa', status: 'reading' }, now)
    expect(onlyReading).toMatchObject({ library: { total: 1 }, activity: { chapters: 8, works: 1 } })
    expect(onlyReading.timeline.filter(({ chapters }) => chapters > 0)).toEqual([{ start: '2026-08-17', chapters: 8, works: 1 }])
  })

  it('mostra o mesmo total da retrospectiva do ano', () => {
    const fixture = setup()
    const { library, progress } = fixture.services
    for (const [index, title] of ['Alfa', 'Beta', 'Gama'].entries()) {
      const work = createMinimalWork(fixture, title, '10')
      for (const [step, chapterLabel] of ['22', '23', '90', '95'].entries()) {
        progress.updateProgress({ workId: work.id, chapterLabel, confirmSuspicious: true, occurredAt: new Date(2026, 2 + step, 3 + index, 23, 30).toISOString() })
      }
    }
    const now = new Date(2027, 0, 10)
    const statistics = library.getStatistics({ period: 'all', groupBy: 'month' }, now)
    const retrospective = library.getRetrospective({ year: 2026 }, now)!
    expect(statistics.activity.chapters).toBe(54)
    expect(retrospective.chapters).toBe(statistics.activity.chapters)
    expect(retrospective.adjustments).toEqual(statistics.adjustments)
    expect(statistics.timeline.map(({ start, chapters }) => [start, chapters])).toEqual([['2026-03-01', 36], ['2026-04-01', 3], ['2026-05-01', 0], ['2026-06-01', 15]])
  })

  it('aplica os intervalos ao histórico e exclui da leitura as obras na Lixeira até restaurá-las', () => {
    const fixture = setup()
    const work = createMinimalWork(fixture)
    const { progress, library, works } = fixture.services
    const now = new Date(2026, 10, 8, 12)
    for (const [daysAgo, chapterLabel] of [[89, '1'], [29, '2'], [6, '3'], [0, '4']] as const) {
      const occurredAt = new Date(2026, 10, 8 - daysAgo, 8).toISOString()
      progress.updateProgress({ workId: work.id, chapterLabel, occurredAt })
    }
    for (const [period, chapters] of [[7, 2], [30, 3], [90, 3], ['all', 3]] as const) {
      expect(library.getStatistics({ period, groupBy: 'month' }, now).activity.chapters).toBe(chapters)
    }
    works.moveToTrash({ workId: work.id })
    expect(library.getStatistics({ period: 'all', groupBy: 'month' }, now)).toMatchObject({ library: { total: 0 }, activity: { chapters: 0 } })
    works.restoreWork({ workId: work.id })
    expect(library.getStatistics({ period: 'all', groupBy: 'month' }, now).activity.chapters).toBe(3)
  })

  it('resume 20 mil registros sem travar nem devolver o histórico bruto', () => {
    const fixture = setup()
    const work = createMinimalWork(fixture)
    const now = new Date('2026-09-05T15:00:00.000Z')
    fixture.db.prepare(`
      WITH RECURSIVE seq(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM seq WHERE i < 20000)
      INSERT INTO reading_history(id, work_id, event_type, old_chapter_number, new_chapter_number, occurred_at, created_at)
      SELECT 'test-' || i, @workId, 'progress_update', i, i + 1, strftime('%Y-%m-%dT%H:%M:%fZ', @now, '-' || (i % 400) || ' days', '-' || (i / 400 * 10) || ' minutes'), @now FROM seq
    `).run({ workId: work.id, now: now.toISOString() })
    const started = performance.now()
    const statistics = fixture.services.library.getStatistics({ period: 'all', groupBy: 'day' }, now)
    expect(performance.now() - started).toBeLessThan(2_000)
    expect(statistics.activity).toMatchObject({ chapters: 20_000, works: 1 })
    expect(statistics.adjustments.count).toBe(0)
    expect(statistics.timeline).toHaveLength(180)
    expect(statistics.timelineTruncated).toBe(true)
    expect(statistics.ranking).toHaveLength(1)
  })
})
