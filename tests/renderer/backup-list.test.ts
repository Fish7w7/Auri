import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { BackupRecord } from '@shared/contracts'
import { BackupList } from '@renderer/components/settings/BackupList'
import { selectBackups, toggleBackupRange } from '@renderer/lib/backups'

const now = new Date('2026-12-29T12:00:00.000Z')
const backup = (day: number, type: BackupRecord['type'] = 'manual'): BackupRecord => ({
  path: `C:\\b\\${day}`, fileName: `${day}.auri-backup`, size: 1024, workCount: 84, type,
  createdAt: new Date(now.getTime() - day * 86_400_000).toISOString()
})
const backups = [0, 1, 2, 3, 10, 29, 31, 60].map((day) => backup(day, day % 2 ? 'auto' : 'manual'))
const days = (paths: Iterable<string>) => [...paths].map((path) => Number(path.split('\\').at(-1)))
const render = (list: BackupRecord[]) => renderToStaticMarkup(createElement(BackupList, { backups: list, busy: false, onRestore() {}, onDelete() {} }))

describe('seleção de backups', () => {
  it('os atalhos escolhem só o que prometem', () => {
    expect(days(selectBackups(backups, 'keep-recent', now))).toEqual([29, 31, 60])
    expect(days(selectBackups(backups, 'older', now))).toEqual([31, 60])
    expect(days(selectBackups(backups, 'automatic', now))).toEqual([1, 3, 29, 31])
    expect(selectBackups(backups, 'all', now)).toHaveLength(8)
    expect(selectBackups(backups.slice(0, 5), 'keep-recent', now)).toEqual([])
  })

  it('com Shift marca e desmarca o intervalo nos dois sentidos', () => {
    const path = (day: number) => `C:\\b\\${day}`
    const first = toggleBackupRange(backups, new Set(), path(1), null)
    expect(days(first)).toEqual([1])
    const range = toggleBackupRange(backups, first, path(10), path(1))
    expect(days(range).sort((a, b) => a - b)).toEqual([1, 2, 3, 10])
    expect(days(toggleBackupRange(backups, range, path(2), path(10)))).toEqual([1])
    expect(days(toggleBackupRange(backups, new Set(), path(3), 'removido'))).toEqual([3])
  })

  it('mostra os mais recentes primeiro e só oferece atalhos que fazem diferença', () => {
    const many = Array.from({ length: 12 }, (_, index) => backup(index))
    const html = render(many)
    expect(html.match(/<article/g)).toHaveLength(8)
    expect(html).toContain('Mostrar todos os 12 backups')
    expect(html).toContain('Todos menos os 5 mais recentes')
    expect(html).not.toContain('Com mais de 30 dias')
    expect(html.match(/Mais recente</g)).toHaveLength(1)
    expect(html).not.toContain('backup-list__selection')
    expect(render([backup(0)])).not.toContain('Seleção rápida')
    expect(render([])).toContain('Nenhum backup nesta pasta')
  })
})
