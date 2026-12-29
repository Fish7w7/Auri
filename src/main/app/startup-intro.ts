import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Work } from '@shared/types/domain'
import { INTRO_COVER_LIMIT, INTRO_COVER_MINIMUM, type StartupIntroKind } from '@shared/startup-intro'

const REMEMBERED_WORKS = 24
const WORK_ID = /^[\w-]{1,64}$/

interface StartupIntroState {
  lastFullDay: string | null
  workIds: string[]
}

/**
 * A abertura começa antes do banco. Por isso a lista das obras fica pronta desde a sessão anterior,
 * fora do banco e sem títulos; as imagens vêm do cache de capas. Perder o arquivo só troca a
 * abertura completa pela curta uma vez.
 */
export class StartupIntroStore {
  private readonly path: string
  private readonly coverCache: string
  private state: StartupIntroState

  constructor(userDataPath: string, private readonly now: () => Date = () => new Date()) {
    this.path = join(userDataPath, 'data', 'startup-intro.json')
    this.coverCache = join(userDataPath, 'cache', 'covers')
    this.state = this.read()
  }

  /** Completa na primeira abertura do dia; curta nas outras ou sem capas suficientes. */
  kind(): StartupIntroKind {
    return this.state.lastFullDay !== this.today() && this.availableWorks().length >= INTRO_COVER_MINIMUM ? 'full' : 'short'
  }

  async loadCovers(): Promise<string[]> {
    const images = await Promise.all(this.availableWorks().slice(0, INTRO_COVER_LIMIT).map(async (workId) => {
      try { return `data:image/webp;base64,${(await readFile(this.coverPath(workId))).toString('base64')}` } catch { return null }
    }))
    const covers = images.filter((image): image is string => image !== null)
    if (covers.length >= INTRO_COVER_MINIMUM) this.save({ ...this.state, lastFullDay: this.today() })
    return covers
  }

  remember(works: readonly Work[]): void {
    const workIds = selectIntroWorks(works).filter((workId) => existsSync(this.coverPath(workId))).slice(0, REMEMBERED_WORKS)
    if (workIds.join() !== this.state.workIds.join()) this.save({ ...this.state, workIds })
  }

  private availableWorks(): string[] {
    return this.state.workIds.filter((workId) => existsSync(this.coverPath(workId)))
  }

  private coverPath(workId: string): string { return join(this.coverCache, `${workId}.webp`) }

  private today(): string {
    const date = this.now()
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
  }

  private read(): StartupIntroState {
    try {
      const raw = JSON.parse(readFileSync(this.path, 'utf8')) as Partial<StartupIntroState>
      return {
        lastFullDay: typeof raw.lastFullDay === 'string' ? raw.lastFullDay : null,
        workIds: Array.isArray(raw.workIds) ? raw.workIds.filter((id): id is string => typeof id === 'string' && WORK_ID.test(id)) : []
      }
    } catch { return { lastFullDay: null, workIds: [] } }
  }

  private save(state: StartupIntroState): void {
    this.state = state
    const temporary = `${this.path}.next`
    try {
      writeFileSync(temporary, `${JSON.stringify({ version: 1, ...state })}\n`, 'utf8')
      renameSync(temporary, this.path)
    } catch {
      // A abertura é decorativa: falhar aqui nunca pode atrapalhar a inicialização.
      try { rmSync(temporary, { force: true }) } catch { /* nada a limpar */ }
    }
  }
}

/** Obras em leitura primeiro, das mais recentes para as mais antigas. Ocultas da Home e abandonadas ficam de fora. */
export function selectIntroWorks(works: readonly Work[]): string[] {
  const priority = (work: Work) => work.userStatus === 'reading' ? 0 : 1
  return works
    .filter((work) => !work.deletedAt && !work.hiddenFromHome && work.userStatus !== 'dropped' && work.cover.type === 'remote')
    .sort((a, b) => priority(a) - priority(b) || (b.lastReadAt ?? '').localeCompare(a.lastReadAt ?? '') || a.id.localeCompare(b.id))
    .map((work) => work.id)
}
