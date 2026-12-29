import type Database from 'better-sqlite3'
import type { Migration } from '@shared/types/database'
import { normalizeSearchText } from '@shared/utils/normalize-search-text'
import { cleanSavedWorkTitle } from '@shared/utils/normalize-work-title'

/** Obras cadastradas com o título da aba: tira o site e o capítulo que vieram junto do nome. */
export function createCleanPageTitlesMigration(db: Database.Database): Migration {
  return {
    version: 6,
    name: '006_clean_page_titles',
    up() {
      const works = db.prepare('SELECT id, title FROM works').all() as Array<{ id: string; title: string }>
      const sources = db.prepare('SELECT name, domain FROM sources WHERE work_id = ?')
      const update = db.prepare('UPDATE works SET title = ?, normalized_title = ? WHERE id = ?')
      for (const work of works) {
        const title = cleanSavedWorkTitle(work.title, sources.all(work.id) as Array<{ name: string | null; domain: string }>)
        if (title !== work.title) update.run(title, normalizeSearchText(title), work.id)
      }
    }
  }
}
