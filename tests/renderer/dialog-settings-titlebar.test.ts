import { createElement } from 'react'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { adjacentCardSize, cardPreviewMetrics } from '@renderer/components/settings/CardSizeSetting'
import { formatIntegrityCheckedAt } from '@renderer/components/settings/MaintenanceSettings'
import { adjacentSettingsSection, searchSettings, SETTING_ENTRIES, SETTINGS_SECTIONS } from '@renderer/components/settings/settings-index'
import { backupCountLabel } from '@renderer/lib/backups'
import { parseRoute } from '@renderer/app/navigation'
import { ConfirmDialog, Dialog, runDialogAction } from '@renderer/components/ui/Dialog'
import { Button } from '@renderer/components/ui/Button'

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) return sourceFiles(path)
    return /\.(?:ts|tsx)$/.test(entry.name) ? [path] : []
  })
}

describe('modais, Configurações e title bar do Auri', () => {
  it('expõe a nova arquitetura de Configurações sem uma categoria genérica Avançado', () => {
    const labels: readonly string[] = SETTINGS_SECTIONS.map((item) => item.label)
    expect(labels).toEqual([
      'Aparência',
      'Biblioteca e Home',
      'Capítulos',
      'Backup e dados',
      'Manutenção',
      'Extensão do navegador',
      'Atualizações',
      'Atalhos',
      'Primeiros Passos',
      'Sobre'
    ])
    expect(labels.includes('Avançado')).toBe(false)
  })

  it('navega pelas categorias com setas, Home e End', () => {
    expect(adjacentSettingsSection('appearance', 'ArrowUp')).toBe('about')
    expect(adjacentSettingsSection('appearance', 'ArrowDown')).toBe('library')
    expect(adjacentSettingsSection('about', 'ArrowDown')).toBe('appearance')
    expect(adjacentSettingsSection('maintenance', 'Home')).toBe('appearance')
    expect(adjacentSettingsSection('maintenance', 'ArrowDown')).toBe('browser-extension')
    expect(adjacentSettingsSection('library', 'End')).toBe('about')
  })
  it('expõe os estados visuais e resumos da nova experiência', () => {
    expect(backupCountLabel(0)).toBe('0 backups')
    expect(backupCountLabel(1)).toBe('1 backup')
    expect(formatIntegrityCheckedAt('2026-08-25T14:42:00-03:00', new Date('2026-08-25T18:00:00-03:00'))).toContain('Verificado hoje')
  })

  it('a prévia dos cards segue a proporção da Biblioteca e as setas percorrem os tamanhos', () => {
    expect(cardPreviewMetrics('small')).toEqual({ width: 71, gap: 7 })
    expect(cardPreviewMetrics('large').width / cardPreviewMetrics('medium').width).toBeCloseTo(216 / 178)
    expect(adjacentCardSize('small', 'ArrowRight')).toBe('medium')
    expect(adjacentCardSize('large', 'ArrowDown')).toBe('small')
    expect(adjacentCardSize('small', 'ArrowLeft')).toBe('large')
    expect(adjacentCardSize('small', 'Tab')).toBeNull()
  })

  it('lembra a última ordenação da Biblioteca sem uma preferência duplicada', () => {
    const library = readFileSync(join(process.cwd(), 'src/renderer/src/pages/LibraryPage.tsx'), 'utf8')
    expect(SETTING_ENTRIES.some((entry) => /ordena/i.test(entry.title))).toBe(false)
    expect(library).toContain('updateSettings({ librarySort: sort })')
  })

  it('a busca encontra configurações sem acento, por sinônimo ou pela seção', () => {
    const ids = (query: string) => searchSettings(query).map((entry) => entry.id)
    expect(ids('introducao')[0]).toBe('intro')
    expect(ids('apagar backup')).toEqual(['backup-list'])
    expect(ids('sinopse')).toEqual(['enrichment'])
    expect(ids('capítulos')).toEqual(expect.arrayContaining(['chapter-check', 'chapter-interval', 'chapter-notifications']))
    expect(ids('   ')).toEqual([])
    expect(ids('xyz')).toEqual([])
  })

  it('cada resultado da busca aponta para uma linha que existe na tela', () => {
    const directory = join(process.cwd(), 'src/renderer/src/components/settings')
    const source = readdirSync(directory).filter((name) => name.endsWith('.tsx')).map((name) => readFileSync(join(directory, name), 'utf8')).join('\n')
    for (const { id } of SETTING_ENTRIES) if (id) expect(source, id).toMatch(new RegExp(`(?: id|data-setting)="${id}"`))
  })

  it('abre qualquer seção pelo endereço e ignora as desconhecidas', () => {
    expect(parseRoute('#/settings/chapters')).toEqual({ page: 'settings', section: 'chapters' })
    expect(parseRoute('#/settings/avancado')).toEqual({ page: 'settings', section: undefined })
  })

  it('mantém semântica, descrição, loading e erro no modal compartilhado', () => {
    const html = renderToStaticMarkup(createElement(Dialog, {
      open: true,
      title: 'Operação não concluída',
      description: 'Descrição associada.',
      busy: true,
      error: 'Falha tratada dentro do Auri.',
      onClose() {},
      footer: createElement(Button, null, 'Fechar')
    }))
    expect(html).toContain('role="dialog"')
    expect(html).toContain('aria-modal="true"')
    expect(html).toContain('aria-describedby=')
    expect(html).toContain('aria-busy="true"')
    expect(html).toContain('role="alert"')
  })

  it('mantém o modal aberto e apresenta o erro de uma ação assíncrona', async () => {
    const errors: string[] = []
    await expect(runDialogAction(async () => { throw new Error('Backup bloqueado para teste.') }, (message) => errors.push(message))).resolves.toBe(false)
    expect(errors).toEqual(['Backup bloqueado para teste.'])
  })

  it('usa cancelamento como foco inicial seguro em confirmações destrutivas', () => {
    const html = renderToStaticMarkup(createElement(ConfirmDialog, {
      open: true,
      title: 'Excluir backup?',
      description: 'Esta ação não pode ser desfeita.',
      confirmLabel: 'Excluir backup',
      danger: true,
      onClose() {},
      onConfirm() {}
    }))
    expect(html).toContain('data-dialog-initial-focus="true"')
    expect(html).toContain('button--danger')
    expect(html).toContain('Cancelar')
    expect(html).toContain('Excluir backup')
  })

  it('não usa confirm, alert ou prompt nativos no Renderer', () => {
    const renderer = join(process.cwd(), 'src/renderer/src')
    const source = sourceFiles(renderer).map((file) => readFileSync(file, 'utf8')).join('\n')
    expect(source).not.toMatch(/window\.(?:confirm|alert|prompt)\s*\(/)
    expect(source).not.toMatch(/(?:globalThis|self)\.(?:confirm|alert|prompt)\s*\(/)
  })

  it('mantém dialogs de sistema somente no fluxo de recuperação anterior ao Renderer', () => {
    const source = readFileSync(join(process.cwd(), 'src/main/application/startup-recovery.ts'), 'utf8')
    const recovery = source.indexOf('async function showStartupRecovery')
    expect(recovery).toBeGreaterThanOrEqual(0)
    const messageBoxes = [...source.matchAll(/dialog\.showMessageBox\s*\(/g)].map((match) => match.index ?? -1)
    expect(messageBoxes.length).toBeGreaterThan(0)
    expect(messageBoxes.every((index) => index > recovery)).toBe(true)
  })

  it('integra o divisor à title bar inteira sem uma camada azul separada no frame', () => {
    const css = readFileSync(join(process.cwd(), 'src/renderer/src/styles/global.css'), 'utf8')
    const windowSetup = readFileSync(join(process.cwd(), 'src/main/windows/create-main-window.ts'), 'utf8')
    expect(css).not.toContain('.window-frame::after')
    expect(css).toMatch(/\.window-titlebar \{[^}]*box-shadow: inset 0 -1px var\(--shimmer-highlight\)/)
    expect(windowSetup).toContain("titleBarStyle: 'hidden'")
    expect(windowSetup).toContain('titleBarOverlay: {')
    expect(windowSetup).toContain("color: '#00000000'")
    expect(windowSetup).not.toMatch(/titleBarOverlay:\s*\{[^}]*height:/s)
  })
})
