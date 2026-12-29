import { useEffect, useState } from 'react'
import type { SystemStatus } from '@shared/contracts'
import { APP_BRAND } from '@shared/constants/app-branding'
import { BrandMark } from '../shell/BrandMark'
import { LoadingState } from '../ui/States'
import { SettingsGroup, SettingsHeading } from './SettingRow'

const SHORTCUTS: ReadonlyArray<{ title: string; items: ReadonlyArray<{ keys: string[]; description: string }> }> = [
  { title: 'Em qualquer tela', items: [
    { keys: ['Ctrl', 'K'], description: 'Abrir a busca rápida' },
    { keys: ['Ctrl', 'N'], description: 'Adicionar uma obra' },
    { keys: ['/'], description: 'Ir para a pesquisa da página atual' }
  ] },
  { title: 'Formulários e seleção', items: [
    { keys: ['Ctrl', 'S'], description: 'Salvar o que está sendo editado' },
    { keys: ['Shift', 'Clique'], description: 'Selecionar vários backups em sequência' },
    { keys: ['Esc'], description: 'Fechar a janela atual, sair da seleção ou pular a introdução' }
  ] },
  { title: 'No navegador, com a extensão', items: [
    { keys: ['Alt', 'A'], description: 'Abrir a Auri Extension' }
  ] }
]

export function ShortcutSettings() {
  return <>
    <SettingsHeading title="Atalhos" description="Comandos de teclado do Auri e da extensão." />
    {SHORTCUTS.map((group) => <SettingsGroup key={group.title} title={group.title}>
      <dl className="shortcut-list">{group.items.map(({ keys, description }) => <div key={description}><dt>{keys.map((key, index) => <span key={key}>{index > 0 && <i aria-hidden="true">+</i>}<kbd>{key}</kbd></span>)}</dt><dd>{description}</dd></div>)}</dl>
    </SettingsGroup>)}
  </>
}

export function AboutSettings() {
  const [system, setSystem] = useState<SystemStatus | null>(null)
  useEffect(() => { void window.auri.system.getStatus().then(setSystem, () => undefined) }, [])
  return <>
    <SettingsHeading title="Sobre" description="Esta instalação do Auri." />
    <SettingsGroup title="Auri">
      <div className="about-brand"><BrandMark large /><div><strong>{APP_BRAND.name}</strong><p>{APP_BRAND.tagline}</p><span>Versão {system?.appVersion ?? '—'}</span></div></div>
      {system ? <dl className="settings-info-list"><div><dt>Banco de dados</dt><dd>Schema {system.database.schemaVersion}</dd></div><div><dt>Formato de backup</dt><dd>Versão {system.backupFormatVersion}</dd></div><div><dt>Plataforma</dt><dd>{system.platform.label}</dd></div></dl> : <LoadingState />}
    </SettingsGroup>
  </>
}
