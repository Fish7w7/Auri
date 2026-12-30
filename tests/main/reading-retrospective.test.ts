import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { isRetrospectiveOpen, retrospectiveSeason } from '@shared/retrospective'
import type { ReadingHistory } from '@shared/types/domain'
import { createDomainFixture, createMinimalWork } from '../fixtures/domain-fixture'

const fixtures: Array<ReturnType<typeof createDomainFixture>> = []
function setup() {
  const fixture = createDomainFixture()
  fixtures.push(fixture)
  let sequence = 0
  const record = (workId: string, at: Date, from: number, to: number, extra: Partial<ReadingHistory> = {}) => fixture.repositories.history.create({
    id: `retro-${++sequence}`, workId, sourceId: null, eventType: 'progress_update',
    oldChapter: { label: String(from), number: from }, newChapter: { label: String(to), number: to },
    sourceNameSnapshot: null, sourceDomainSnapshot: null, note: null, revertsHistoryId: null,
    occurredAt: at.toISOString(), createdAt: at.toISOString(), ...extra
  })
  const works = ['Alfa', 'Beta', 'Gama'].map((title) => createMinimalWork(fixture, title, '1'))
  return { fixture, record, works, library: fixture.services.library }
}
afterEach(() => { for (const fixture of fixtures.splice(0)) fixture.db.close() })

/** Horários locais: a retrospectiva é contada no fuso da pessoa. */
const at = (month: number, day: number, hour: number, minute = 0, second = 0) => new Date(2026, month - 1, day, hour, minute, second)
const afterYear = new Date(2027, 5, 1)

describe('retrospectiva de leitura', () => {
  it('conta capítulos, dias e sessões por obra no fuso local', () => {
    const { record, works: [alfa, beta, gama], library } = setup()
    record(alfa.id, at(1, 1, 0, 5), 10, 20)
    record(alfa.id, at(3, 9, 23, 30), 20, 32)
    record(beta.id, at(3, 9, 23, 40), 1, 9)
    record(gama.id, at(12, 31, 23, 50), 40, 40.5)
    const data = library.getRetrospective({ year: 2026 }, afterYear)!
    expect(data).toMatchObject({ year: 2026, chapters: 31, adjustments: { chapters: 0, count: 0 } })
    expect(data.works).toEqual([
      { id: alfa.id, title: 'Alfa', chapters: 22, days: 2 },
      { id: beta.id, title: 'Beta', chapters: 8, days: 1 },
      { id: gama.id, title: 'Gama', chapters: 1, days: 1 }
    ])
    expect(data.sessions[0]).toEqual({ work: 0, day: '2026-01-01', hour: 0, chapters: 10, firstChapter: 11 })
    expect(data.sessions[3]).toEqual({ work: 2, day: '2026-12-31', hour: 23, chapters: 1, firstChapter: null })
    expect(library.getRetrospective({ year: 2025 }, afterYear)).toBeNull()
  })

  it('separa acertos de progresso da leitura, inclusive os feitos clique a clique', () => {
    const { record, works: [alfa, beta, gama], library } = setup()
    for (const [index, work] of [alfa, beta, gama].entries()) record(work.id, at(5, 2 + index, 20), 10, 22)
    record(alfa.id, at(6, 1, 12), 22, 200)
    for (let click = 0; click < 39; click += 1) record(beta.id, at(6, 2, 21, 25, click % 60), 22 + click, 23 + click)
    // Poucos cliques seguidos continuam sendo leitura, em uma sessão só.
    for (let click = 0; click < 4; click += 1) record(gama.id, at(6, 3, 21, 0, click), 22 + click, 23 + click)
    const data = library.getRetrospective({ year: 2026 }, afterYear)!
    expect(data.chapters).toBe(40)
    expect(data.adjustments).toEqual({ chapters: 217, count: 2 })
    expect(data.sessions.at(-1)).toMatchObject({ work: 2, chapters: 4, firstChapter: 23 })
  })

  it('mantém uma maratona registrada capítulo a capítulo', () => {
    const { record, works: [alfa, beta, gama], library } = setup()
    for (let chapter = 0; chapter < 40; chapter += 1) record(alfa.id, new Date(at(6, 5, 21).getTime() + chapter * 90_000), 10 + chapter, 11 + chapter)
    record(beta.id, at(6, 6, 21), 1, 2)
    record(gama.id, at(6, 6, 22), 1, 2)
    expect(library.getRetrospective({ year: 2026 }, afterYear)).toMatchObject({ chapters: 42, adjustments: { count: 0 }, works: [{ chapters: 40, days: 1 }, {}, {}] })
  })

  it('ignora o que foi desfeito, correções e obras na Lixeira', () => {
    const { fixture, record, works: [alfa, beta, gama], library } = setup()
    const extra = createMinimalWork(fixture, 'Delta', '1')
    for (const [index, work] of [alfa, beta, gama, extra].entries()) record(work.id, at(5, 2 + index, 20), 1, 13)
    const undone = record(alfa.id, at(7, 1, 20), 13, 23)
    record(alfa.id, at(7, 1, 21), 23, 13, { eventType: 'undo', revertsHistoryId: undone.id })
    record(beta.id, at(7, 2, 20), 13, 20, { eventType: 'correction' })
    expect(library.getRetrospective({ year: 2026 }, afterYear)!.chapters).toBe(48)
    fixture.services.works.moveToTrash({ workId: extra.id })
    const data = library.getRetrospective({ year: 2026 }, afterYear)!
    expect(data.chapters).toBe(36)
    expect(data.coverWorks.map(({ title }) => title)).toEqual(['Alfa', 'Beta', 'Gama'])
  })

  it('só aparece com leitura suficiente e a partir de 15 de dezembro', () => {
    const { record, works: [alfa, beta, gama], library } = setup()
    record(alfa.id, at(5, 1, 20), 1, 21)
    record(beta.id, at(5, 2, 20), 1, 21)
    expect(library.getRetrospective({ year: 2026 }, afterYear)).toBeNull()
    record(gama.id, at(5, 3, 20), 1, 2)
    expect(library.getRetrospective({ year: 2026 }, new Date(2026, 11, 14, 23, 59))).toBeNull()
    expect(library.listRetrospectiveYears(new Date(2026, 11, 14))).toEqual([])
    expect(library.getRetrospective({ year: 2026 }, new Date(2026, 11, 15))).not.toBeNull()
    expect(library.listRetrospectiveYears(afterYear)).toEqual([2026])
    expect(() => library.getRetrospective({ year: 'ontem' })).toThrow()
  })

  it('fica na Home até o fim de janeiro', () => {
    expect(retrospectiveSeason(new Date(2026, 11, 14))).toBeNull()
    expect(retrospectiveSeason(new Date(2026, 11, 15))).toBe(2026)
    expect(retrospectiveSeason(new Date(2027, 0, 31))).toBe(2026)
    expect(retrospectiveSeason(new Date(2027, 1, 1))).toBeNull()
    expect(isRetrospectiveOpen(2026, new Date(2027, 6, 1))).toBe(true)
    expect(isRetrospectiveOpen(2027, new Date(2027, 6, 1))).toBe(false)
  })

  it('grava o pôster só quando o conteúdo é um PNG', async () => {
    const { library } = setup()
    const directory = mkdtempSync(join(tmpdir(), 'auri-poster-'))
    try {
      const image = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
      const path = join(directory, 'poster.png')
      await expect(library.saveRetrospectivePoster(path, library.parseRetrospectivePoster({ year: 2026, image }))).resolves.toEqual({ path })
      expect(new Uint8Array(readFileSync(path))).toEqual(image)
      expect(() => library.parseRetrospectivePoster({ year: 2026, image: new TextEncoder().encode('<script>') })).toThrow()
      expect(() => library.parseRetrospectivePoster({ year: 2026, image: 'texto' })).toThrow()
    } finally { rmSync(directory, { recursive: true, force: true }) }
  })
})
