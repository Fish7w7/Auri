import type { BackupRecord } from '@shared/contracts'
import { formatBytes } from './format-bytes'

const DAY_MS = 86_400_000

export type BackupSelection = 'all' | 'older' | 'keep-recent' | 'automatic'
export const KEEP_RECENT_BACKUPS = 5
export const OLD_BACKUP_DAYS = 30

export const BACKUP_SELECTIONS: ReadonlyArray<{ id: BackupSelection; label: string }> = [
  { id: 'keep-recent', label: `Todos menos os ${KEEP_RECENT_BACKUPS} mais recentes` },
  { id: 'older', label: `Com mais de ${OLD_BACKUP_DAYS} dias` },
  { id: 'automatic', label: 'Automáticos' },
  { id: 'all', label: 'Todos' }
]

/** `backups` já vem do mais recente para o mais antigo. */
export function selectBackups(backups: readonly BackupRecord[], selection: BackupSelection, now = new Date()): string[] {
  const matches = (backup: BackupRecord, index: number) => {
    if (selection === 'keep-recent') return index >= KEEP_RECENT_BACKUPS
    if (selection === 'older') return now.getTime() - Date.parse(backup.createdAt) > OLD_BACKUP_DAYS * DAY_MS
    return selection === 'all' || backup.type === 'auto'
  }
  return backups.filter(matches).map((backup) => backup.path)
}

/** Com Shift, marca ou desmarca tudo entre o último clique e este, como em uma lista de arquivos. */
export function toggleBackupRange(backups: readonly BackupRecord[], selected: ReadonlySet<string>, path: string, anchor: string | null): Set<string> {
  const next = new Set(selected)
  const select = !selected.has(path)
  const from = anchor === null ? -1 : backups.findIndex((backup) => backup.path === anchor)
  const to = backups.findIndex((backup) => backup.path === path)
  const range = from < 0 ? [path] : backups.slice(Math.min(from, to), Math.max(from, to) + 1).map((backup) => backup.path)
  for (const item of range) if (select) next.add(item); else next.delete(item)
  return next
}

export function totalBackupSize(backups: readonly Pick<BackupRecord, 'size'>[]): number {
  return backups.reduce((total, backup) => total + backup.size, 0)
}

export function backupCountLabel(count: number): string {
  return `${count} ${count === 1 ? 'backup' : 'backups'}`
}

export function formatBackupDate(value: string, now = new Date()): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Data indisponível'
  const sameDay = (other: Date) => date.getFullYear() === other.getFullYear() && date.getMonth() === other.getMonth() && date.getDate() === other.getDate()
  const time = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  if (sameDay(now)) return `Hoje, ${time}`
  if (sameDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return `Ontem, ${time}`
  return `${date.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' })}, ${time}`
}

export function backupWorkCountLabel(count: number): string | null {
  if (!Number.isFinite(count) || count < 0) return null
  return `${count} ${count === 1 ? 'obra' : 'obras'}`
}

export function formatBackupMetadata(backup: Pick<BackupRecord, 'size' | 'workCount'>): string {
  return [backupWorkCountLabel(backup.workCount), formatBytes(backup.size)].filter(Boolean).join(' • ')
}

export function backupTypeLabel(type: BackupRecord['type']): string {
  return ({ manual: 'Backup manual', auto: 'Backup automático', before_restore: 'Antes da restauração', before_import: 'Antes da importação', before_migration: 'Antes da migração', before_merge: 'Antes da mesclagem' })[type]
}

export function backupTypeDescription(type: BackupRecord['type']): string | null {
  return ({
    manual: null,
    auto: null,
    before_restore: 'Protegeu sua biblioteca antes de uma restauração.',
    before_import: 'Criado antes de importar dados para a biblioteca.',
    before_migration: 'Criado antes de uma atualização mudar a estrutura dos dados.',
    before_merge: 'Criado antes de mesclar duas obras.'
  })[type]
}
