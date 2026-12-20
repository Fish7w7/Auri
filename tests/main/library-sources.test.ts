import { afterEach, describe, expect, it } from 'vitest'
import { createDomainFixture, createMinimalWork } from '../fixtures/domain-fixture'

describe('Consulta de fontes da Biblioteca', () => {
  const fixture = createDomainFixture()
  afterEach(() => fixture.db.close())

  it('includes all source statuses for works outside the trash and shares preferred-source persistence', () => {
    const { services } = fixture
    const work = createMinimalWork(fixture, 'Primeira obra', '5')
    const trashed = createMinimalWork(fixture, 'Obra excluída')
    const first = services.sources.createSource({ workId: work.id, seriesUrl: 'https://one.test/auri', isPreferred: true })
    const second = services.sources.createSource({ workId: work.id, seriesUrl: 'https://two.test/auri' })
    const archived = services.sources.createSource({ workId: work.id, seriesUrl: 'https://three.test/auri', status: 'archived' })
    services.sources.createSource({ workId: trashed.id, seriesUrl: 'https://one.test/trashed' })
    services.works.moveToTrash({ workId: trashed.id })

    expect(services.sources.listLibrary()).toHaveLength(3)
    expect(services.sources.listLibrary()).toContainEqual({ source: archived, workTitle: work.title })
    services.sources.setPreferredSource({ sourceId: second.id })
    expect(services.sources.listLibrary()).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: expect.objectContaining({ id: first.id, isPreferred: false }) }),
      expect.objectContaining({ source: expect.objectContaining({ id: second.id, isPreferred: true, lastUsedAt: null }) })
    ]))
    expect(services.works.getWork({ workId: work.id }).lastReadChapter?.label).toBe('5')
  })
})
