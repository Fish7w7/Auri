import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import type { AppSettings, FirstStepsProgress, UpdateSettingsRequest } from '@shared/contracts'
import { DomainError } from '@shared/errors/domain-error'
import { appSettingsSchema, updateSettingsSchema } from '@shared/schemas/settings'
import type { Logger } from '../logging/logger'
import { parseDomainInput } from './service-utils'

const DEFAULT_SETTINGS: AppSettings = appSettingsSchema.parse({})
type SettingsListener = (settings: AppSettings) => void

export function readStoredSettings(settingsPath: string): AppSettings {
  if (!existsSync(settingsPath)) return { ...DEFAULT_SETTINGS }
  return appSettingsSchema.parse(JSON.parse(readFileSync(settingsPath, 'utf8')))
}

export class SettingsService {
  private readonly listeners = new Set<SettingsListener>()

  constructor(
    private readonly settingsPath: string,
    private readonly logger: Logger
  ) {}

  getSettings(): AppSettings {
    try {
      return readStoredSettings(this.settingsPath)
    } catch (error) {
      this.logger.warn('app', 'Configurações inválidas; usando defaults.', {
        event: 'settings.invalid',
        errorCode: error instanceof Error ? error.name : 'UNKNOWN'
      })
      return { ...DEFAULT_SETTINGS }
    }
  }

  onDidChange(listener: SettingsListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  updateSettings(input: unknown): AppSettings {
    const patch = parseDomainInput(updateSettingsSchema, input) as UpdateSettingsRequest
    return this.save(appSettingsSchema.parse({ ...this.getSettings(), ...patch }))
  }

  saveFirstSteps(firstSteps: FirstStepsProgress): void {
    this.save({ ...this.getSettings(), firstSteps })
  }

  private save(next: AppSettings): AppSettings {
    const temporaryPath = `${this.settingsPath}.next`
    try {
      writeFileSync(temporaryPath, `${JSON.stringify(next, null, 2)}\n`, 'utf8')
      renameSync(temporaryPath, this.settingsPath)
    } catch (error) {
      try { rmSync(temporaryPath, { force: true }) } catch { /* preserva o erro original */ }
      this.logger.error('app', 'Não foi possível salvar configurações.', {
        event: 'settings.write_failed',
        errorCode: error instanceof Error ? error.name : 'UNKNOWN'
      })
      throw new DomainError('INTERNAL_ERROR', 'Não foi possível salvar suas preferências.')
    }
    for (const listener of this.listeners) {
      try { listener(next) }
      catch (error) {
        this.logger.error('app', 'Configuração salva, mas a aplicação em runtime não pôde ser atualizada.', {
          event: 'settings.listener_failed',
          errorCode: error instanceof Error ? error.name : 'UNKNOWN'
        })
      }
    }
    return next
  }
}
