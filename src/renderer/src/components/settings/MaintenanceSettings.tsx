import { useCallback, useEffect, useState } from 'react'
import type { CoverCacheUsage, SystemDiagnostics } from '@shared/contracts'
import { useAppContext } from '../../app/app-context'
import { mapDomainError } from '../../lib/format'
import { formatBytes } from '../../lib/format-bytes'
import { Button } from '../ui/Button'
import { ConfirmDialog } from '../ui/Dialog'
import { ErrorState, LoadingState } from '../ui/States'
import { useToast } from '../ui/Toast'
import { SettingRow, SettingsGroup, SettingsHeading } from './SettingRow'

export function formatIntegrityCheckedAt(value: string, now = new Date()): string {
  const checkedAt = new Date(value)
  const sameDay = checkedAt.getFullYear() === now.getFullYear() && checkedAt.getMonth() === now.getMonth() && checkedAt.getDate() === now.getDate()
  const date = sameDay ? 'hoje' : checkedAt.toLocaleDateString('pt-BR')
  return 'Verificado ' + date + ' às ' + checkedAt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
}

export function MaintenanceSettings({ onOpenBackups }: { onOpenBackups(): void }) {
  const { settings } = useAppContext()
  const { showToast } = useToast()
  const [diagnostics, setDiagnostics] = useState<SystemDiagnostics | null>(null)
  const [cache, setCache] = useState<CoverCacheUsage | null>(null)
  const [backupDirectory, setBackupDirectory] = useState<string | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [busy, setBusy] = useState(false)
  const [clearCacheOpen, setClearCacheOpen] = useState(false)
  const load = useCallback(async () => {
    void window.auri.covers.usage().then(setCache, () => setCache(null))
    void window.auri.backup.state().then((state) => setBackupDirectory(state.directory), () => undefined)
    try { setDiagnostics(await window.auri.system.getDiagnostics()); setLoadError(false) } catch { setLoadError(true) }
  }, [])
  useEffect(() => { void load() }, [load])

  const run = async (action: () => Promise<unknown>, success?: string, reload = false) => {
    setBusy(true)
    try {
      if (await action() === false) return
      if (reload) await load()
      if (success) showToast({ kind: 'success', message: success })
    } catch (error) { showToast({ kind: 'error', message: mapDomainError(error) }) } finally { setBusy(false) }
  }

  const heading = <SettingsHeading title="Manutenção" description="Espaço usado, verificações e informações para suporte." />
  if (!diagnostics) return <>{heading}{loadError ? <ErrorState title="Não foi possível carregar o diagnóstico." description="A Biblioteca não foi alterada." onRetry={() => void load()} /> : <LoadingState />}</>
  const { status, storage, integrity } = diagnostics
  const usage = [
    { id: 'backups', label: 'Backups', bytes: storage.backupsBytes },
    { id: 'cache', label: 'Cache de capas', bytes: cache?.bytes ?? storage.coverCacheBytes },
    { id: 'database', label: 'Biblioteca', bytes: storage.databaseBytes },
    { id: 'covers', label: 'Capas personalizadas', bytes: storage.customCoversBytes }
  ]
  const total = usage.reduce((sum, item) => sum + item.bytes, 0)
  return <>
    {heading}
    <SettingsGroup id="storage" title="Armazenamento">
      <div className="storage-usage">
        <p><strong>{formatBytes(total)}</strong> usados pelo Auri neste computador</p>
        <div className="storage-usage__bar" aria-hidden="true">{usage.filter((item) => item.bytes > 0).map((item) => <i key={item.id} data-usage={item.id} style={{ flexGrow: item.bytes }} />)}</div>
        <dl className="settings-info-list">{usage.map((item) => <div key={item.id}><dt><i data-usage={item.id} aria-hidden="true" />{item.label}</dt><dd>{formatBytes(item.bytes)}{item.id === 'cache' && ` de ${settings.coverCacheMaxMb} MB`}</dd></div>)}</dl>
      </div>
      <SettingRow title="Liberar espaço dos backups" description="Selecione os antigos e exclua vários de uma vez."><Button onClick={onOpenBackups}>Ver backups</Button></SettingRow>
      <SettingRow id="cover-cache" title="Limpar cache de capas" description="As capas são baixadas de novo quando forem necessárias. As personalizadas ficam."><Button disabled={busy} onClick={() => setClearCacheOpen(true)}>Limpar cache</Button></SettingRow>
    </SettingsGroup>
    <SettingsGroup title="Verificação">
      <SettingRow id="integrity" title="Integridade da Biblioteca" description="Só lê o banco; nada é corrigido ou alterado."><Button disabled={busy} onClick={() => void run(() => window.auri.system.checkIntegrity(), 'Verificação concluída.', true)}>Verificar integridade</Button></SettingRow>
      {integrity && <div className={'integrity-result ' + (integrity.healthy ? 'is-healthy' : 'has-issues')}><strong>{integrity.summary}</strong><p>{formatIntegrityCheckedAt(integrity.checkedAt)}</p>{!integrity.healthy && <details><summary>Ver detalhes técnicos</summary><ul>{integrity.quickCheck.filter((item) => item !== 'ok').map((item, index) => <li key={'quick-' + index}>{item}</li>)}{integrity.foreignKeyIssues.map((item, index) => <li key={'fk-' + index}>Referência inválida em {item.table} → {item.parent} (FK {item.foreignKeyId})</li>)}</ul></details>}</div>}
    </SettingsGroup>
    <SettingsGroup id="folders" title="Pastas">
      <SettingRow title="Dados do aplicativo" description={<span className="diagnostic-path" title={status.paths.root}>{status.paths.root}</span>}><Button disabled={busy} onClick={() => void run(() => window.auri.system.openDataFolder())}>Abrir</Button></SettingRow>
      <SettingRow title="Backups" description={<span className="diagnostic-path" title={backupDirectory ?? status.paths.backups}>{backupDirectory ?? status.paths.backups}</span>}><Button disabled={busy} onClick={() => void run(() => window.auri.system.openBackupsFolder())}>Abrir</Button></SettingRow>
      <SettingRow title="Registros" description={<span className="diagnostic-path" title={status.paths.logs}>{status.paths.logs}</span>}><Button disabled={busy} onClick={() => void run(() => window.auri.system.openLogsFolder())}>Abrir</Button></SettingRow>
    </SettingsGroup>
    <SettingsGroup title="Suporte">
      <SettingRow id="diagnostic" title="Relatório de diagnóstico" description="Descreve o ambiente e a instalação, sem incluir sua Biblioteca."><div className="setting-inline"><Button disabled={busy} onClick={() => void run(() => window.auri.system.copySystemInfo(), 'Informações do sistema copiadas.')}>Copiar informações</Button><Button disabled={busy} onClick={() => void run(async () => Boolean(await window.auri.system.exportDiagnostic()), 'Diagnóstico exportado.')}>Exportar diagnóstico</Button></div></SettingRow>
    </SettingsGroup>
    <ConfirmDialog open={clearCacheOpen} title="Limpar cache de capas?" description="As capas remotas serão baixadas de novo aos poucos. Obras e capas personalizadas não mudam." confirmLabel="Limpar cache" onClose={() => setClearCacheOpen(false)} onConfirm={async () => {
      await window.auri.system.clearCoverCache()
      window.dispatchEvent(new Event('auri:cover-cache-changed'))
      await load()
      setClearCacheOpen(false)
      showToast({ kind: 'success', message: 'Cache de capas limpo.' })
    }} />
  </>
}
