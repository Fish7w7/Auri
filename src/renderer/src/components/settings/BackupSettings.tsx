import { useCallback, useEffect, useRef, useState } from 'react'
import type { BackupPreview, BackupRecord, BackupState, ImportPreview } from '@shared/contracts'
import { APP_BRAND } from '@shared/constants/app-branding'
import { useAppContext } from '../../app/app-context'
import { useSaveSettings } from '../../hooks/use-save-settings'
import { applyLibraryImport } from '../../lib/apply-library-import'
import { backupCountLabel, backupTypeLabel, formatBackupDate, formatBackupMetadata, totalBackupSize } from '../../lib/backups'
import { mapDomainError } from '../../lib/format'
import { formatBytes } from '../../lib/format-bytes'
import { Button } from '../ui/Button'
import { ConfirmDialog, Dialog } from '../ui/Dialog'
import { Select } from '../ui/Select'
import { Switch } from '../ui/Switch'
import { useToast } from '../ui/Toast'
import { BackupList } from './BackupList'
import { SettingRow, SettingsGroup, SettingsHeading } from './SettingRow'

export function BackupSettings() {
  const { settings, refreshData } = useAppContext()
  const save = useSaveSettings()
  const { showToast, updateToast } = useToast()
  const [backup, setBackup] = useState<BackupState | null>(null)
  const [busy, setBusy] = useState(false)
  const [restorePreview, setRestorePreview] = useState<BackupPreview | BackupRecord | null>(null)
  const [deleting, setDeleting] = useState<BackupRecord[]>([])
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null)
  const [restoreTrash, setRestoreTrash] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)

  const load = useCallback(async () => setBackup(await window.auri.backup.state()), [])
  useEffect(() => { void load().catch((error) => showToast({ kind: 'error', message: mapDomainError(error) })) }, [load, settings.backupDirectory, settings.backupRetention, showToast])

  /** Cancelar uma escolha de arquivo ou pasta devolve `false` e não mostra nada. */
  const run = async (action: () => Promise<unknown>, success?: string) => {
    if (busy) return
    setBusy(true)
    try {
      if (await action() === false) return
      await load()
      if (success) showToast({ kind: 'success', message: success })
    } catch (error) { showToast({ kind: 'error', message: mapDomainError(error) }) } finally { setBusy(false) }
  }
  const create = async () => {
    if (busy) return
    const toast = showToast({ kind: 'progress', message: 'Criando backup…', dedupeKey: 'backup-create' })
    setBusy(true)
    try {
      await window.auri.backup.create()
      refreshData()
      await load()
      updateToast(toast, { kind: 'success', message: 'Backup criado' })
    } catch (error) { updateToast(toast, { kind: 'error', message: mapDomainError(error) }) } finally { setBusy(false) }
  }
  const closeDelete = () => {
    const single = deleting.length === 1 ? deleting[0].fileName : null
    setDeleting([])
    if (single) window.requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>(`[data-backup="${CSS.escape(single)}"] button[aria-haspopup="menu"]`)?.focus())
  }
  const confirmDelete = async () => {
    const { deleted, failed } = await window.auri.backup.deleteMany({ paths: deleting.map((item) => item.path) })
    setDeleting([])
    await load()
    showToast(failed
      ? { kind: 'warning', message: `${backupCountLabel(deleted)} na Lixeira. ${failed === 1 ? '1 não pôde ser excluído' : `${failed} não puderam ser excluídos`} e continua na lista.` }
      : { kind: 'success', message: deleted === 1 ? 'Backup excluído' : `${deleted} backups excluídos`, dedupeKey: 'backup-delete' })
  }
  const applyImport = (strategy: 'keep_current' | 'use_imported') => run(async () => {
    if (!importPreview) return false
    const result = await applyLibraryImport(window.auri.transfer.applyImport, { path: importPreview.path, strategy, restoreTrash }, refreshData)
    setImportPreview(null)
    if (result.skipped) showToast({ kind: 'info', message: result.skipped + ' correspondências prováveis ou itens da Lixeira não foram alterados.' })
  }, 'Importação concluída.')

  const backups = backup?.backups ?? []
  const latest = backups[0]
  const everything = deleting.length > 0 && deleting.length === backups.length
  return <>
    <SettingsHeading title="Backup e dados" description="Cópias de segurança da sua biblioteca e formas de levar seus dados para outro lugar." />
    <section className="settings-status" data-setting="backup-create">
      <div>
        <strong>{!backup ? 'Carregando backups…' : latest ? `Último backup: ${formatBackupDate(latest.createdAt).replace(/^./, (letter) => letter.toLocaleLowerCase('pt-BR'))}` : 'Você ainda não tem backups'}</strong>
        <p>{latest ? `${backupTypeLabel(latest.type)} • ${formatBackupMetadata(latest)}` : 'Uma cópia guarda o banco, as preferências e as capas personalizadas.'}</p>
      </div>
      <Button variant="primary" disabled={busy} onClick={() => void create()}>Criar backup</Button>
    </section>
    <SettingsGroup id="backup-list" title="Seus backups">
      {backup && <BackupList backups={backups} busy={busy} listRef={listRef} onRestore={setRestorePreview} onDelete={setDeleting} />}
    </SettingsGroup>
    <SettingsGroup title="Backups automáticos">
      <SettingRow id="backup-automatic" title="Criar automaticamente" description="Mantém cópias recentes sem você precisar lembrar."><Switch checked={settings.backupAutomatic} label="Criar backups automaticamente" onCheckedChange={(backupAutomatic) => save({ backupAutomatic })} /></SettingRow>
      <SettingRow title="Frequência"><Select label="Frequência" disabled={!settings.backupAutomatic} value={settings.backupFrequency} onChange={(backupFrequency) => save({ backupFrequency: backupFrequency as 'daily' | 'weekly' })} options={[{ value: 'daily', label: 'Diário' }, { value: 'weekly', label: 'Semanal' }]} /></SettingRow>
      <SettingRow title="Manter os últimos" description="Os automáticos mais antigos saem sozinhos. Os manuais e os de proteção ficam até você excluir."><Select label="Manter os últimos" disabled={!settings.backupAutomatic} value={String(settings.backupRetention)} onChange={(backupRetention) => save({ backupRetention: Number(backupRetention) })} options={[...new Set([5, 10, 20, 30, settings.backupRetention])].sort((a, b) => a - b).map((value) => ({ value: String(value), label: value + ' automáticos' }))} /></SettingRow>
      <SettingRow id="backup-folder" title="Pasta dos backups" description={<span className={backup && !backup.directoryAvailable ? 'setting-warning diagnostic-path' : 'diagnostic-path'} title={backup?.directory}>{backup?.directory ?? 'Carregando…'}{backup && !backup.directoryAvailable ? ' · Pasta indisponível; o Auri usará a pasta padrão.' : ''}</span>}>
        <div className="setting-inline"><Button disabled={busy} onClick={() => void run(() => window.auri.backup.openFolder())}>Abrir</Button><Button disabled={busy} onClick={() => void run(async () => Boolean(await window.auri.backup.chooseDirectory()), 'Pasta de backups atualizada.')}>Alterar</Button></div>
      </SettingRow>
    </SettingsGroup>
    <SettingsGroup title="Restaurar, exportar e importar">
      <SettingRow title="Restaurar de um arquivo" description="Use um backup guardado fora da pasta do Auri."><Button disabled={busy} onClick={() => void run(async () => { const preview = await window.auri.backup.chooseRestore(); if (preview) setRestorePreview(preview); return Boolean(preview) })}>Escolher backup</Button></SettingRow>
      <SettingRow id="export" title="Exportar biblioteca" description="JSON leva tudo para outro Auri; CSV é um resumo para abrir em planilha."><div className="setting-inline"><Button disabled={busy} onClick={() => void run(async () => Boolean(await window.auri.transfer.exportJson()), 'Biblioteca exportada em JSON.')}>Exportar JSON</Button><Button disabled={busy} onClick={() => void run(async () => Boolean(await window.auri.transfer.exportCsv()), 'Resumo exportado em CSV.')}>Exportar CSV</Button></div></SettingRow>
      <SettingRow id="import" title="Importar biblioteca" description="Traz as obras de um JSON exportado pelo Auri. Você revisa antes."><Button disabled={busy} onClick={() => void run(async () => { const preview = await window.auri.transfer.chooseImport(); if (preview) { setRestoreTrash(false); setImportPreview(preview) } return Boolean(preview) })}>Importar</Button></SettingRow>
    </SettingsGroup>

    <ConfirmDialog open={deleting.length > 0} title={deleting.length === 1 ? 'Excluir este backup?' : `Excluir ${deleting.length} backups?`} danger
      context={deleting.length === 1 ? <BackupContext backup={deleting[0]} /> : deleting.length ? <div className="backup-dialog-context"><strong>{backupCountLabel(deleting.length)}, {formatBytes(totalBackupSize(deleting))}</strong><span>De {formatBackupDate(deleting.at(-1)!.createdAt)} até {formatBackupDate(deleting[0].createdAt)}</span></div> : undefined}
      description={`${deleting.length === 1 ? 'O arquivo vai' : 'Os arquivos vão'} para a Lixeira do Windows. Sua biblioteca atual não muda.`}
      warning={everything ? 'Você ficará sem nenhum backup.' : deleting.some((item) => item.path === latest?.path) ? 'O backup mais recente está incluído.' : undefined}
      confirmLabel={deleting.length === 1 ? 'Excluir backup' : `Excluir ${deleting.length} backups`} onClose={closeDelete} onConfirm={confirmDelete} />
    <ConfirmDialog open={!!restorePreview} title="Restaurar este backup?" context={restorePreview ? <BackupContext backup={restorePreview} /> : undefined} description={`Sua biblioteca atual será substituída pelos dados deste backup. Antes disso, o ${APP_BRAND.name} criará uma cópia de segurança do estado atual. O aplicativo será reiniciado ao concluir.`} confirmLabel="Restaurar" onClose={() => setRestorePreview(null)} onConfirm={async () => { if (!restorePreview) return; await window.auri.backup.restore({ path: restorePreview.path }); setRestorePreview(null) }} />
    <Dialog open={!!importPreview} title="Revisar importação" description={importPreview ? importPreview.total + ' obras: ' + importPreview.newWorks + ' novas, ' + importPreview.exactMatches + ' correspondências exatas, ' + importPreview.probableMatches + ' prováveis, ' + importPreview.trashMatches + ' na Lixeira e ' + importPreview.conflicts + ' conflitos.' : ''} busy={busy} onClose={() => { if (!busy) setImportPreview(null) }}
      footer={<><Button disabled={busy} onClick={() => void applyImport('keep_current')}>Manter dados atuais</Button><Button variant="primary" disabled={busy} onClick={() => void applyImport('use_imported')}>{busy ? 'Importando…' : 'Usar dados importados'}</Button></>}>
      <div className="import-preview"><p>Correspondências prováveis ficam separadas para evitar duplicação. Escolha o que vale quando a mesma obra tiver dados diferentes.</p><label className="check-field"><input type="checkbox" checked={restoreTrash} disabled={busy} onChange={(event) => setRestoreTrash(event.target.checked)} /><span>Restaurar as que estão na Lixeira</span></label></div>
    </Dialog>
  </>
}

function BackupContext({ backup }: { backup: BackupRecord | BackupPreview }) {
  return <div className="backup-dialog-context"><strong>{backupTypeLabel(backup.type)}</strong><time dateTime={backup.createdAt}>{formatBackupDate(backup.createdAt)}</time><span>{formatBackupMetadata(backup)}</span></div>
}
