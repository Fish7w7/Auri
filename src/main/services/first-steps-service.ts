import { existsSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type Database from 'better-sqlite3'
import type { DataPaths, FirstStepsProgress } from '@shared/contracts'
import type { SettingsService } from './settings-service'
import type { Logger } from '../logging/logger'

export function initializeFirstSteps(paths: DataPaths, settings: SettingsService): void {
  // Electron pode criar caches antes de os serviços iniciarem. Use apenas arquivos do Auri.
  if (existsSync(paths.settings) || existsSync(join(paths.root, 'native-bridge'))) return
  const dataDirectories = [dirname(paths.database), paths.logs, paths.backups, paths.assets]
  if (dataDirectories.some((directory) => readdirSync(directory).length > 0)) return
  settings.saveFirstSteps({ dismissed: false, workAdded: false, sourceAdded: false, backupCreated: false })
}

export class FirstStepsService {
  constructor(private readonly db: Database.Database, private readonly settings: SettingsService, private readonly logger: Logger) {}

  getProgress(): FirstStepsProgress | null {
    const current = this.settings.getSettings().firstSteps
    if (!current || (current.workAdded && current.sourceAdded)) return current
    const row = this.db.prepare(`SELECT EXISTS(SELECT 1 FROM works) AS work_added,
      EXISTS(SELECT 1 FROM sources) AS source_added`).get() as { work_added: number; source_added: number }
    const next = { ...current, workAdded: current.workAdded || !!row.work_added, sourceAdded: current.sourceAdded || !!row.source_added }
    if (next.workAdded !== current.workAdded || next.sourceAdded !== current.sourceAdded) {
      try { this.settings.saveFirstSteps(next) }
      catch { this.logger.warn('app', 'Não foi possível salvar o progresso de Primeiros Passos.', { event: 'first_steps.progress_save_failed' }) }
    }
    return next
  }

  dismiss(): FirstStepsProgress | null {
    const current = this.getProgress()
    if (!current || current.dismissed) return current
    const next = { ...current, dismissed: true }
    this.settings.saveFirstSteps(next)
    return next
  }

  recordLibraryChange(): void {
    try { this.getProgress() }
    catch { this.logger.warn('app', 'Não foi possível consultar o progresso de Primeiros Passos.', { event: 'first_steps.progress_query_failed' }) }
  }
}
