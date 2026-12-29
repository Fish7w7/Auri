import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useShortcutScope } from '../app/keyboard-shortcuts'
import { FirstStepsSettings } from '../components/home/FirstSteps'
import { AboutSettings, ShortcutSettings } from '../components/settings/AboutSettings'
import { AppearanceSettings } from '../components/settings/AppearanceSettings'
import { BackupSettings } from '../components/settings/BackupSettings'
import { BrowserExtensionSettings } from '../components/settings/BrowserExtensionSettings'
import { ChapterSettings } from '../components/settings/ChapterSettings'
import { LibrarySettings } from '../components/settings/LibrarySettings'
import { MaintenanceSettings } from '../components/settings/MaintenanceSettings'
import { SettingsHeading } from '../components/settings/SettingRow'
import { adjacentSettingsSection, searchSettings, SETTINGS_GROUPS, settingsSectionLabel, type SettingEntry, type SettingsSection } from '../components/settings/settings-index'
import { UpdatesSettings } from '../components/settings/UpdatesSettings'
import { Icon } from '../components/ui/Icon'

const HIGHLIGHT_MS = 1_800
/** Algumas seções carregam dados antes de desenhar a linha procurada. */
const TARGET_TIMEOUT_MS = 2_000

/** Voltar às Configurações na mesma sessão reabre onde a pessoa estava. */
let lastSection: SettingsSection = 'appearance'

export function SettingsPage({ initialSection }: { initialSection?: SettingsSection }) {
  const [section, setSection] = useState<SettingsSection>(initialSection ?? lastSection)
  const [query, setQuery] = useState('')
  const [target, setTarget] = useState<{ id: string } | null>(null)
  const panelRef = useRef<HTMLElement>(null)
  const navRef = useRef<HTMLElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  useShortcutScope({ focusSearch: () => searchRef.current?.focus() })
  useEffect(() => { lastSection = section }, [section])

  useLayoutEffect(() => { if (panelRef.current) panelRef.current.scrollTop = 0 }, [section])
  useLayoutEffect(() => {
    if (!target) return
    const started = performance.now()
    let frame = 0
    let timer = 0
    let element: HTMLElement | null = null
    const reveal = () => {
      element = panelRef.current?.querySelector<HTMLElement>(`[data-setting="${target.id}"]`) ?? null
      if (!element) { if (performance.now() - started < TARGET_TIMEOUT_MS) frame = requestAnimationFrame(reveal); return }
      element.scrollIntoView({ block: 'center' })
      element.classList.add('is-highlighted')
      element.querySelector<HTMLElement>('button:not(:disabled), input:not(:disabled)')?.focus({ preventScroll: true })
      timer = window.setTimeout(() => element?.classList.remove('is-highlighted'), HIGHLIGHT_MS)
    }
    frame = requestAnimationFrame(reveal)
    return () => { cancelAnimationFrame(frame); window.clearTimeout(timer); element?.classList.remove('is-highlighted') }
  }, [target])

  const results = searchSettings(query)
  const searching = query.trim().length > 0
  const open = (next: SettingsSection, settingId = '') => {
    setSection(next)
    setTarget(settingId ? { id: settingId } : null)
  }
  const openEntry = (entry: SettingEntry) => { setQuery(''); open(entry.section, entry.id) }
  const focusNav = (selector: string) => window.requestAnimationFrame(() => navRef.current?.querySelector<HTMLElement>(selector)?.focus())

  const onNavigationKey = (event: KeyboardEvent<HTMLElement>) => {
    const inSearch = event.target === searchRef.current
    if (event.key === 'Escape' && searching) { event.preventDefault(); event.stopPropagation(); setQuery(''); searchRef.current?.focus(); return }
    if (inSearch && event.key === 'Enter' && results[0]) { event.preventDefault(); openEntry(results[0]); return }
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key) || (inSearch && event.key !== 'ArrowDown')) return
    event.preventDefault()
    if (searching) {
      const items = [...navRef.current?.querySelectorAll<HTMLElement>('.settings-results button') ?? []]
      const index = items.indexOf(event.target as HTMLElement)
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : index + (event.key === 'ArrowDown' ? 1 : -1)
      if (next < 0) searchRef.current?.focus(); else items[Math.min(next, items.length - 1)]?.focus()
      return
    }
    const next = inSearch ? section : adjacentSettingsSection(section, event.key as 'ArrowUp' | 'ArrowDown' | 'Home' | 'End')
    open(next)
    focusNav(`[data-settings-section="${next}"]`)
  }

  return <div className="page settings-page">
    <div className="settings-layout">
      <nav ref={navRef} aria-label="Seções de Configurações" onKeyDown={onNavigationKey}>
        <h1 className="sr-only">Configurações</h1>
        <label className="settings-search"><Icon name="search" /><span className="sr-only">Buscar configuração</span><input ref={searchRef} type="search" value={query} placeholder="Buscar" onChange={(event) => setQuery(event.target.value)} /></label>
        {searching ? <div className="settings-results">
          <p role="status">{results.length ? `${results.length} ${results.length === 1 ? 'resultado' : 'resultados'}` : 'Nenhuma configuração encontrada'}</p>
          {results.map((entry) => <button key={entry.section + entry.id + entry.title} onClick={() => openEntry(entry)}><strong>{entry.title}</strong><small>{settingsSectionLabel(entry.section)}</small></button>)}
        </div> : SETTINGS_GROUPS.map((group) => <div className="settings-nav-group" key={group.label} role="group" aria-label={group.label}>
          <span className="settings-nav-label" aria-hidden="true">{group.label}</span>
          {group.sections.map((item) => <button key={item.id} data-settings-section={item.id} aria-current={section === item.id ? 'page' : undefined} className={section === item.id ? 'is-active' : ''} onClick={() => open(item.id)}><Icon name={item.icon} /><span>{item.label}</span></button>)}
        </div>)}
      </nav>
      <section ref={panelRef} className="settings-panel" aria-label={settingsSectionLabel(section)}>
        {section === 'appearance' && <AppearanceSettings />}
        {section === 'library' && <LibrarySettings />}
        {section === 'chapters' && <ChapterSettings />}
        {section === 'backup-data' && <BackupSettings />}
        {section === 'maintenance' && <MaintenanceSettings onOpenBackups={() => open('backup-data', 'backup-list')} />}
        {section === 'updates' && <UpdatesSettings />}
        {section === 'browser-extension' && <BrowserExtensionSettings />}
        {section === 'shortcuts' && <ShortcutSettings />}
        {section === 'first-steps' && <><SettingsHeading title="Primeiros Passos" description="O essencial para começar, sempre à mão." /><section className="settings-group"><FirstStepsSettings /></section></>}
        {section === 'about' && <AboutSettings />}
      </section>
    </div>
  </div>
}
