/**
 * Obras de cada aviso de capítulos novos, guardadas no momento em que o aviso foi clicado. A rota
 * `#/library/aviso/<id>` aponta para elas, então voltar de uma obra ou recarregar a janela mantém
 * a mesma lista, mesmo que os selos já tenham sido vistos.
 */
const STORAGE_KEY = 'auri:chapter-notices'
const MAX_NOTICES = 20

type Notices = Record<string, { workIds: string[]; createdAt: number }>

function read(): Notices {
  try { return JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '{}') as Notices } catch { return {} }
}

export function rememberChapterNotice(workIds: readonly string[], now = Date.now()): string {
  const id = now.toString(36) + Math.random().toString(36).slice(2, 6)
  const notices = Object.entries({ ...read(), [id]: { workIds: [...new Set(workIds)], createdAt: now } })
    .sort(([, left], [, right]) => right.createdAt - left.createdAt)
    .slice(0, MAX_NOTICES)
  try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(notices))) } catch { /* sem armazenamento, vale só a navegação atual */ }
  memory.set(id, [...new Set(workIds)])
  return id
}

const memory = new Map<string, string[]>()

export function chapterNoticeWorkIds(id: string): string[] | null {
  return memory.get(id) ?? read()[id]?.workIds ?? null
}
