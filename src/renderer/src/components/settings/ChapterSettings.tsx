import { useAppContext } from '../../app/app-context'
import { useChapterTracking } from '../../app/chapter-tracking'
import { navigateToWork } from '../../app/navigation'
import { useSaveSettings } from '../../hooks/use-save-settings'
import { formatCheckTime } from '../../lib/chapter-tracking'
import { ChapterCheckButton } from '../chapters/ChapterCheckButton'
import { ChapterFailures } from '../chapters/ChapterFailures'
import { Select } from '../ui/Select'
import { Switch } from '../ui/Switch'
import { SettingRow, SettingsGroup, SettingsHeading } from './SettingRow'

export function ChapterSettings() {
  const { settings } = useAppContext()
  const save = useSaveSettings()
  const { overview, state } = useChapterTracking()
  const tracked = Object.values(overview.tracking).filter((item) => item.support === 'verifiable').length
  return <>
    <SettingsHeading title="Capítulos" description="Quando o Auri procura capítulos novos e como avisa você." />
    <section className="settings-status">
      <div>
        <strong>{tracked === 1 ? '1 obra acompanhada' : `${tracked} obras acompanhadas`}</strong>
        <p>{overview.checkedAt ? `Última verificação ${formatCheckTime(overview.checkedAt)}` : 'Ainda não verificado'}{overview.accumulated > 0 ? `, com ${overview.accumulated} ${overview.accumulated === 1 ? 'obra' : 'obras'} de 5 ou mais capítulos pra ler` : ''}.</p>
        {!state?.running && <ChapterFailures onOpenWork={(workId) => navigateToWork(workId, 'direct')} />}
      </div>
      <ChapterCheckButton />
    </section>
    <SettingsGroup title="Verificação automática">
      <SettingRow id="chapter-check" title="Verificar automaticamente" description="Confere em segundo plano as obras com fonte do ToonLivre. A LycanToons não permite essa consulta.">
        <Switch checked={settings.chapterAutoCheck} label="Verificar capítulos automaticamente" onCheckedChange={(chapterAutoCheck) => save({ chapterAutoCheck })} />
      </SettingRow>
      <SettingRow id="chapter-interval" title="Frequência" description="Com o Auri fechado, a próxima verificação acontece quando ele abrir.">
        <Select label="Frequência da verificação" value={settings.chapterAutoCheckInterval} disabled={!settings.chapterAutoCheck} onChange={(value) => save({ chapterAutoCheckInterval: value as '6h' | '12h' | '24h' })} options={[{ value: '6h', label: 'A cada 6 horas' }, { value: '12h', label: 'A cada 12 horas' }, { value: '24h', label: 'Uma vez por dia' }]} />
      </SettingRow>
      <SettingRow id="chapter-notifications" title="Avisar sobre capítulos novos" description="Mostra uma notificação do Windows quando a verificação automática encontra novidades.">
        <Switch checked={settings.chapterNotifications} disabled={!settings.chapterAutoCheck} label="Avisar sobre capítulos novos" onCheckedChange={(chapterNotifications) => save({ chapterNotifications })} />
      </SettingRow>
    </SettingsGroup>
  </>
}
