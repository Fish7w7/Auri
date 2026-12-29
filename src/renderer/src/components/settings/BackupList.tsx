import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type { BackupRecord } from '@shared/contracts'
import { BACKUP_SELECTIONS, backupCountLabel, backupTypeDescription, backupTypeLabel, formatBackupDate, formatBackupMetadata, selectBackups, toggleBackupRange, totalBackupSize, type BackupSelection } from '../../lib/backups'
import { formatBytes } from '../../lib/format-bytes'
import { Button } from '../ui/Button'
import { KeyboardMenu } from '../ui/KeyboardMenu'

const INITIAL_ROWS = 8

export function BackupList({ backups, busy, onRestore, onDelete, listRef }: {
  backups: BackupRecord[]
  busy: boolean
  onRestore(backup: BackupRecord): void
  onDelete(backups: BackupRecord[]): void
  listRef?: RefObject<HTMLDivElement | null>
}) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [expanded, setExpanded] = useState(false)
  const anchor = useRef<string | null>(null)
  // Um backup pode sair da pasta por fora do Auri ou pela limpeza automática.
  useEffect(() => setSelected((current) => {
    const known = new Set(backups.map((backup) => backup.path))
    const next = [...current].filter((path) => known.has(path))
    return next.length === current.size ? current : new Set(next)
  }), [backups])
  const presets = useMemo(() => BACKUP_SELECTIONS.map((item) => ({ ...item, paths: selectBackups(backups, item.id) }))
    .filter((item) => item.paths.length > 0 && (item.id === 'all' || item.paths.length < backups.length)), [backups])

  if (!backups.length) return <p className="settings-empty-note">Nenhum backup nesta pasta. Crie o primeiro para proteger sua biblioteca.</p>
  const chosen = backups.filter((backup) => selected.has(backup.path))
  const visible = expanded ? backups : backups.slice(0, INITIAL_ROWS)
  const choose = (id: BackupSelection, paths: string[]) => {
    anchor.current = null
    setSelected(new Set(paths))
    // A seleção precisa estar à vista antes de qualquer exclusão.
    if (id !== 'automatic' || paths.length) setExpanded(true)
  }
  return <div className="backup-list" ref={listRef}>
    <div className="backup-list__toolbar">
      <label><input type="checkbox" aria-label="Selecionar todos os backups" checked={chosen.length === backups.length} ref={(input) => { if (input) input.indeterminate = chosen.length > 0 && chosen.length < backups.length }} disabled={busy} onChange={(event) => choose('all', event.target.checked ? backups.map((backup) => backup.path) : [])} /><span>{backupCountLabel(backups.length)}, {formatBytes(totalBackupSize(backups))}</span></label>
      {presets.length > 1 && <div role="group" aria-label="Seleção rápida"><span>Selecionar</span>{presets.map((preset) => <button type="button" key={preset.id} disabled={busy} aria-pressed={preset.paths.length === chosen.length && preset.paths.every((path) => selected.has(path))} onClick={() => choose(preset.id, preset.paths)}>{preset.label}</button>)}</div>}
    </div>
    <div className="backup-manager-list">{visible.map((backup, index) => <article key={backup.path} data-backup={backup.fileName} className={selected.has(backup.path) ? 'is-selected' : ''}>
      <input type="checkbox" aria-label={`Selecionar ${backupTypeLabel(backup.type)}, ${formatBackupDate(backup.createdAt)}`} checked={selected.has(backup.path)} disabled={busy}
        onChange={() => undefined} onClick={(event) => { setSelected(toggleBackupRange(backups, selected, backup.path, event.shiftKey ? anchor.current : null)); anchor.current = backup.path }} />
      <div className="backup-manager-item__copy">
        <div className="backup-manager-item__heading"><time dateTime={backup.createdAt}>{formatBackupDate(backup.createdAt)}</time>{index === 0 && <span className="backup-manager-item__latest">Mais recente</span>}</div>
        <p title={backupTypeDescription(backup.type) ?? undefined}>{backupTypeLabel(backup.type)} • {formatBackupMetadata(backup)}</p>
      </div>
      <div className="backup-manager-item__actions">
        <Button disabled={busy} onClick={() => onRestore(backup)}>Restaurar</Button>
        <KeyboardMenu className="backup-item-menu" label={`Mais ações para ${backupTypeLabel(backup.type)}, ${formatBackupDate(backup.createdAt)}`}><button className="is-danger" disabled={busy} onClick={() => onDelete([backup])}>Excluir backup</button></KeyboardMenu>
      </div>
    </article>)}</div>
    {backups.length > INITIAL_ROWS && <button type="button" className="backup-list__more" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? 'Mostrar menos' : `Mostrar todos os ${backups.length} backups`}</button>}
    {chosen.length > 0 && <div className="backup-list__selection" role="status">
      <strong>{chosen.length} {chosen.length === 1 ? 'selecionado' : 'selecionados'}</strong><span>{formatBytes(totalBackupSize(chosen))}</span>
      <Button variant="ghost" disabled={busy} onClick={() => { anchor.current = null; setSelected(new Set()) }}>Limpar seleção</Button>
      <Button variant="danger" icon="trash" disabled={busy} onClick={() => onDelete(chosen)}>{chosen.length === 1 ? 'Excluir backup' : `Excluir ${chosen.length} backups`}</Button>
    </div>}
  </div>
}
