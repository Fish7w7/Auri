import Database from 'better-sqlite3'
import { afterEach, describe, expect, it } from 'vitest'
import { createMigrations } from '@main/database/migrations'
import { MigrationRunner } from '@main/database/migrations/migration-runner'
import { TestLogger } from '../fixtures/test-logger'

const NOW = '2026-12-20T00:00:00.000Z'

describe('migration dos títulos vindos da página', () => {
  let db: Database.Database | undefined
  afterEach(() => db?.close())

  it('limpa uma única vez os títulos salvos e preserva o restante da obra', () => {
    db = new Database(':memory:')
    db.pragma('foreign_keys = ON')
    const migrations = createMigrations(db)
    new MigrationRunner(db, new TestLogger(), migrations.slice(0, 5)).run()

    const insert = (id: string, title: string, site: { name: string | null; domain: string } | null) => {
      db!.prepare(`INSERT INTO works (id, title, normalized_title, media_type, user_status, last_read_chapter_label, last_read_chapter_number, created_at, updated_at)
        VALUES (?, ?, 'antigo', 'manhwa', 'reading', '196', 196, ?, ?)`).run(id, title, NOW, NOW)
      if (site) db!.prepare(`INSERT INTO sources (id, work_id, name, domain, series_url, status, is_preferred, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'active', 1, ?, ?)`).run(`source-${id}`, id, site.name, site.domain, `https://${site.domain}/${id}`, NOW, NOW)
    }
    const toonLivre = { name: 'ToonLivre', domain: 'toonlivre.net' }
    insert('capitulo', 'O Conto do Erudito - Capítulo 162 | ToonLivre', toonLivre)
    insert('site', 'Maldita Reencarnação | LycanToons', { name: 'lycantoons.com', domain: 'lycantoons.com' })
    insert('limpa', 'Reinicialização Carmesim', toonLivre)
    insert('sem-fonte', 'Diário | ToonLivre', null)
    const untouched = db.prepare("SELECT * FROM works WHERE id IN ('limpa', 'sem-fonte') ORDER BY id").all()

    const runner = new MigrationRunner(db, new TestLogger(), migrations)
    expect(runner.run()).toBe(6)

    const work = (id: string) => db!.prepare('SELECT * FROM works WHERE id = ?').get(id)
    expect(work('capitulo')).toMatchObject({ title: 'O Conto do Erudito', normalized_title: 'o conto do erudito', last_read_chapter_label: '196', updated_at: NOW })
    expect(work('site')).toMatchObject({ title: 'Maldita Reencarnação', normalized_title: 'maldita reencarnacao' })
    expect(db.prepare("SELECT * FROM works WHERE id IN ('limpa', 'sem-fonte') ORDER BY id").all()).toEqual(untouched)

    db.prepare("UPDATE works SET title = 'Nome meu | ToonLivre' WHERE id = 'capitulo'").run()
    expect(runner.run()).toBe(6)
    expect(work('capitulo')).toMatchObject({ title: 'Nome meu | ToonLivre' })
  })
})
