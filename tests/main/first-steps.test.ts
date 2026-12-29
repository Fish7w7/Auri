import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { resolveDataPaths } from '@main/app/data-paths'
import { FirstStepsService, initializeFirstSteps } from '@main/services/first-steps-service'
import { SettingsService } from '@main/services/settings-service'
import { BackupService } from '@main/services/backup/backup-service'
import { SUPPORTED_SCHEMA_VERSION } from '@main/database/migrations'
import { createDomainFixture, createMinimalWork } from '../fixtures/domain-fixture'
import { TestLogger } from '../fixtures/test-logger'

const cleanup: Array<() => void> = []
afterEach(() => { for (const close of cleanup.splice(0).reverse()) close() })

function profile() {
  const root = mkdtempSync(join(tmpdir(), 'auri-first-steps-'))
  cleanup.push(() => rmSync(root, { force: true, recursive: true }))
  const paths = resolveDataPaths(root)
  const logger = new TestLogger()
  const settings = new SettingsService(paths.settings, logger)
  const open = () => {
    const fixture = createDomainFixture(paths.database)
    cleanup.push(() => { if (fixture.db.open) fixture.db.close() })
    return {
      fixture,
      steps: new FirstStepsService(fixture.db, settings, logger),
      backups: new BackupService(fixture.db, paths, settings, logger, '1.16.0', SUPPORTED_SCHEMA_VERSION, { closeDatabase: () => fixture.db.close() })
    }
  }
  return { paths, settings, open, init: () => initializeFirstSteps(paths, settings) }
}

describe('Primeiros Passos', () => {
  it('only enrolls a new profile and preserves dismissed state across starts', () => {
    const old = profile()
    old.open()
    old.init()
    expect(old.settings.getSettings().firstSteps).toBeNull()
    const settingsOnly = profile()
    writeFileSync(settingsOnly.paths.settings, '{ "cardSize": "large" }')
    settingsOnly.init()
    expect(settingsOnly.settings.getSettings().firstSteps).toBeNull()
    const fresh = profile()
    fresh.init()
    const { steps } = fresh.open()
    expect(steps.getProgress()).toEqual({ dismissed: false, workAdded: false, sourceAdded: false, backupCreated: false })
    steps.dismiss()
    fresh.init()
    expect(fresh.open().steps.getProgress()?.dismissed).toBe(true)
    expect(fresh.settings.updateSettings({ firstSteps: { dismissed: false } }).firstSteps?.dismissed).toBe(true)
  })

  it('keeps completed operations after deletion and recognizes a successful manual backup only', async () => {
    const fresh = profile()
    fresh.init()
    const { fixture, steps, backups } = fresh.open()
    const work = createMinimalWork(fixture)
    const source = fixture.services.sources.createSource({ workId: work.id, seriesUrl: 'https://scan.test/book' })
    steps.recordLibraryChange()
    fixture.services.sources.deleteSourcePermanently({ sourceId: source.id })
    fixture.services.works.moveToTrash({ workId: work.id })
    fixture.services.works.deletePermanently({ workId: work.id })
    await backups.createBackup('auto')
    expect(steps.getProgress()).toMatchObject({ workAdded: true, sourceAdded: true, backupCreated: false })
    const backup = await backups.createBackup()
    expect(steps.getProgress()?.backupCreated).toBe(true)
    await backups.deleteBackups({ paths: [backup.path] })
    expect(fresh.open().steps.getProgress()).toEqual({ dismissed: false, workAdded: true, sourceAdded: true, backupCreated: true })
  })

  it('preserves local progress during restore and never enrolls an existing destination from the archive', async () => {
    const old = profile()
    const oldRuntime = old.open()
    createMinimalWork(oldRuntime.fixture, 'Obra restaurada')
    const legacy = await oldRuntime.backups.createBackup()
    const fresh = profile()
    fresh.init()
    const runtime = fresh.open()
    runtime.steps.dismiss()
    const enrolledBackup = await runtime.backups.createBackup()
    await runtime.backups.restoreBackup(legacy.path)
    expect(fresh.open().steps.getProgress()).toMatchObject({ dismissed: true, workAdded: true, backupCreated: true })
    await oldRuntime.backups.restoreBackup(enrolledBackup.path)
    old.init()
    expect(old.open().steps.getProgress()).toBeNull()
  })
})
