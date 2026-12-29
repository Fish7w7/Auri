import { useAppContext } from '../../app/app-context'
import { useSaveSettings } from '../../hooks/use-save-settings'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { Switch } from '../ui/Switch'
import { useToast } from '../ui/Toast'
import { SettingRow, SettingsGroup, SettingsHeading } from './SettingRow'

const CARD_SIZES = [['small', 'Pequeno', 'Mais obras por linha'], ['medium', 'Médio', 'Equilibrado'], ['large', 'Grande', 'Mais destaque para capas']] as const

export function cardPreviewCount(size: 'small' | 'medium' | 'large'): number {
  return ({ small: 5, medium: 4, large: 3 })[size]
}

export function AppearanceSettings() {
  const { settings, replayIntro } = useAppContext()
  const save = useSaveSettings()
  const { showToast } = useToast()
  const preview = () => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) showToast({ kind: 'info', message: 'O Windows está com os efeitos de animação desligados, então a introdução não é exibida.' })
    else replayIntro()
  }
  return <>
    <SettingsHeading title="Aparência" description="Como a Biblioteca e a janela do Auri se apresentam." />
    <SettingsGroup id="card-size" title="Tamanho dos cards">
      <div className="card-size-options" role="radiogroup" aria-label="Tamanho dos cards">
        {CARD_SIZES.map(([cardSize, label, description]) => <button key={cardSize} role="radio" aria-checked={settings.cardSize === cardSize} className={settings.cardSize === cardSize ? 'is-active' : ''} onClick={() => save({ cardSize })}>
          <span className="card-size-preview" data-card-size={cardSize} aria-hidden="true">{Array.from({ length: cardPreviewCount(cardSize) }, (_, index) => <i key={index} />)}</span>
          <strong>{label}</strong><small>{description}</small><span className="card-size-check" aria-hidden="true"><Icon name="check" /></span>
        </button>)}
      </div>
    </SettingsGroup>
    <SettingsGroup title="Biblioteca e menu">
      <SettingRow id="library-view" title="Visualização da Biblioteca" description="Como a Biblioteca abre. A última ordenação usada também é lembrada.">
        <div className="view-choice" role="group" aria-label="Visualização padrão">
          <button aria-pressed={settings.libraryView === 'grid'} className={settings.libraryView === 'grid' ? 'is-active' : ''} onClick={() => save({ libraryView: 'grid' })}><Icon name="grid" />Grade</button>
          <button aria-pressed={settings.libraryView === 'list'} className={settings.libraryView === 'list' ? 'is-active' : ''} onClick={() => save({ libraryView: 'list' })}><Icon name="list" />Lista</button>
        </div>
      </SettingRow>
      <SettingRow id="sidebar" title="Barra lateral compacta" description="Mostra só os ícones do menu, com mais espaço para as obras.">
        <Switch checked={settings.sidebarCompact} label="Barra lateral compacta" onCheckedChange={(sidebarCompact) => save({ sidebarCompact })} />
      </SettingRow>
    </SettingsGroup>
    <SettingsGroup title="Abrir e fechar">
      <SettingRow id="intro" title="Introdução cinematográfica" description="Na primeira abertura do dia, as capas das suas leituras formam o símbolo do Auri. Nas outras, a abertura é curta.">
        <div className="setting-inline"><Button variant="ghost" onClick={preview}>Ver agora</Button><Switch checked={settings.cinematicIntro} label="Introdução cinematográfica" onCheckedChange={(cinematicIntro) => save({ cinematicIntro })} /></div>
      </SettingRow>
      <SettingRow id="close-to-tray" title="Manter na bandeja ao fechar" description="O X esconde a janela, e o Auri continua verificando capítulos em segundo plano.">
        <Switch checked={settings.closeToTray} label="Manter na bandeja ao fechar" onCheckedChange={(closeToTray) => save({ closeToTray })} />
      </SettingRow>
    </SettingsGroup>
  </>
}
