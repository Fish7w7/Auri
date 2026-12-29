import { normalizeSearchText } from '@shared/utils/normalize-search-text'
import type { IconName } from '../ui/Icon'

export const SETTINGS_GROUPS = [
  { label: 'Preferências', sections: [
    { id: 'appearance', label: 'Aparência', icon: 'grid' },
    { id: 'library', label: 'Biblioteca e Home', icon: 'home' },
    { id: 'chapters', label: 'Capítulos', icon: 'bookmark' }
  ] },
  { label: 'Seus dados', sections: [
    { id: 'backup-data', label: 'Backup e dados', icon: 'library' },
    { id: 'maintenance', label: 'Manutenção', icon: 'settings' }
  ] },
  { label: 'Aplicativo', sections: [
    { id: 'browser-extension', label: 'Extensão do navegador', icon: 'link' },
    { id: 'updates', label: 'Atualizações', icon: 'rotate' },
    { id: 'shortcuts', label: 'Atalhos', icon: 'panel-left' },
    { id: 'first-steps', label: 'Primeiros Passos', icon: 'check' },
    { id: 'about', label: 'Sobre', icon: 'alert' }
  ] }
] as const satisfies ReadonlyArray<{ label: string; sections: ReadonlyArray<{ id: string; label: string; icon: IconName }> }>

export const SETTINGS_SECTIONS = SETTINGS_GROUPS.flatMap((group) => [...group.sections])
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]['id']

export function isSettingsSection(value: string | undefined): value is SettingsSection {
  return SETTINGS_SECTIONS.some((section) => section.id === value)
}

export function adjacentSettingsSection(current: SettingsSection, key: 'ArrowUp' | 'ArrowDown' | 'Home' | 'End'): SettingsSection {
  if (key === 'Home') return SETTINGS_SECTIONS[0].id
  if (key === 'End') return SETTINGS_SECTIONS[SETTINGS_SECTIONS.length - 1].id
  const index = SETTINGS_SECTIONS.findIndex((item) => item.id === current)
  const offset = key === 'ArrowDown' ? 1 : -1
  return SETTINGS_SECTIONS[(index + offset + SETTINGS_SECTIONS.length) % SETTINGS_SECTIONS.length].id
}

export interface SettingEntry {
  /** O mesmo `id` da linha na tela; sem ele, a busca abre a seção. */
  id: string
  section: SettingsSection
  title: string
  keywords: string
}

export const SETTING_ENTRIES: readonly SettingEntry[] = [
  { id: 'card-size', section: 'appearance', title: 'Tamanho dos cards', keywords: 'capas pequeno medio grande grade' },
  { id: 'library-view', section: 'appearance', title: 'Visualização da Biblioteca', keywords: 'grade lista padrao' },
  { id: 'sidebar', section: 'appearance', title: 'Barra lateral compacta', keywords: 'menu recolher icones' },
  { id: 'intro', section: 'appearance', title: 'Introdução cinematográfica', keywords: 'abertura animacao intro capas iniciar' },
  { id: 'close-to-tray', section: 'appearance', title: 'Manter na bandeja ao fechar', keywords: 'segundo plano fechar x minimizar' },
  { id: 'enrichment', section: 'library', title: 'Completar dados das obras', keywords: 'generos sinopse descricao autores metadados' },
  { id: 'home-sections', section: 'library', title: 'Seções da Home', keywords: 'ordem organizar favoritos recentes colecao' },
  { id: 'hidden-works', section: 'library', title: 'Obras ocultas da Home', keywords: 'mostrar esconder' },
  { id: 'chapter-check', section: 'chapters', title: 'Verificar capítulos automaticamente', keywords: 'toonlivre novos segundo plano' },
  { id: 'chapter-interval', section: 'chapters', title: 'Frequência da verificação', keywords: 'horas intervalo capitulos' },
  { id: 'chapter-notifications', section: 'chapters', title: 'Avisar sobre capítulos novos', keywords: 'notificacao windows aviso' },
  { id: 'backup-create', section: 'backup-data', title: 'Criar backup', keywords: 'copia seguranca salvar' },
  { id: 'backup-list', section: 'backup-data', title: 'Excluir ou restaurar backups', keywords: 'apagar limpar antigos varios lista' },
  { id: 'backup-automatic', section: 'backup-data', title: 'Backups automáticos', keywords: 'diario semanal frequencia manter' },
  { id: 'backup-folder', section: 'backup-data', title: 'Pasta dos backups', keywords: 'local diretorio alterar' },
  { id: 'export', section: 'backup-data', title: 'Exportar biblioteca', keywords: 'json csv planilha resumo' },
  { id: 'import', section: 'backup-data', title: 'Importar biblioteca', keywords: 'json trazer' },
  { id: 'storage', section: 'maintenance', title: 'Armazenamento', keywords: 'espaco disco tamanho' },
  { id: 'cover-cache', section: 'maintenance', title: 'Limpar cache de capas', keywords: 'imagens espaco apagar' },
  { id: 'integrity', section: 'maintenance', title: 'Verificar integridade', keywords: 'banco erro corrompido' },
  { id: 'folders', section: 'maintenance', title: 'Pastas do Auri', keywords: 'dados logs abrir' },
  { id: 'diagnostic', section: 'maintenance', title: 'Diagnóstico e suporte', keywords: 'relatorio informacoes tecnicas copiar' },
  { id: '', section: 'browser-extension', title: 'Instalar a extensão', keywords: 'chrome brave edge navegador' },
  { id: '', section: 'updates', title: 'Verificar atualizações', keywords: 'versao nova baixar novidades' },
  { id: '', section: 'shortcuts', title: 'Atalhos de teclado', keywords: 'ctrl teclas comandos alt' },
  { id: '', section: 'first-steps', title: 'Primeiros Passos', keywords: 'ajuda inicio tutorial' },
  { id: '', section: 'about', title: 'Versão do Auri', keywords: 'sobre schema instalacao' }
]

export function searchSettings(query: string): SettingEntry[] {
  const terms = normalizeSearchText(query).split(' ').filter(Boolean)
  if (!terms.length) return []
  return SETTING_ENTRIES.flatMap((entry) => {
    const title = normalizeSearchText(entry.title)
    const all = `${title} ${entry.keywords} ${normalizeSearchText(settingsSectionLabel(entry.section))}`
    if (!terms.every((term) => all.includes(term))) return []
    return [{ entry, score: title.startsWith(terms[0]) ? 0 : terms.every((term) => title.includes(term)) ? 1 : 2 }]
  }).sort((left, right) => left.score - right.score).map(({ entry }) => entry)
}

export function settingsSectionLabel(id: SettingsSection): string {
  return SETTINGS_SECTIONS.find((section) => section.id === id)!.label
}
