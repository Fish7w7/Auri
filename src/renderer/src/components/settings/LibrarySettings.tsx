import { useCallback, useEffect, useState } from 'react'
import type { Work } from '@shared/contracts'
import type { EnrichmentSummary } from '@shared/enrichment'
import { useAppContext } from '../../app/app-context'
import { subscribeToDataChanges } from '../../app/data-changes'
import { STATUS_LABELS, mapDomainError } from '../../lib/format'
import { HomeCustomizationDialog } from '../home/HomeCustomizationDialog'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { useToast } from '../ui/Toast'
import { EnrichmentDialog } from './EnrichmentDialog'
import { SettingRow, SettingsGroup, SettingsHeading } from './SettingRow'

export function enrichmentDescription(summary: EnrichmentSummary | null): string {
  if (!summary) return 'Verificando o que falta nas suas obras…'
  if (!summary.incomplete) return 'Todas as obras têm gêneros e sinopse.'
  const missing = `${summary.incomplete} ${summary.incomplete === 1 ? 'obra está' : 'obras estão'} sem gêneros ou sinopse.`
  if (!summary.supported) return `${missing} As fontes delas não permitem essa consulta.`
  return `${missing} O Auri busca na própria fonte${summary.supported < summary.incomplete ? ` de ${summary.supported} delas` : ''}, e você revisa antes de salvar.`
}

export function LibrarySettings() {
  const { refreshData } = useAppContext()
  const { showToast } = useToast()
  const [hiddenWorks, setHiddenWorks] = useState<Work[] | null>(null)
  const [enrichment, setEnrichment] = useState<EnrichmentSummary | null>(null)
  const [dialog, setDialog] = useState<'hidden' | 'home' | 'enrichment' | null>(null)
  const [busy, setBusy] = useState(false)
  const close = useCallback(() => setDialog(null), [])
  const load = useCallback(() => {
    void window.auri.library.query({ hiddenFromHome: true, sort: 'title_asc' }).then(setHiddenWorks, () => setHiddenWorks((current) => current ?? []))
    void window.auri.enrichment.summary().then(setEnrichment, () => undefined)
  }, [])
  useEffect(() => { load(); return subscribeToDataChanges(load) }, [load])

  const show = async (works: Work[]) => {
    setBusy(true)
    try {
      await window.auri.bulk.setHomeVisibility({ workIds: works.map((work) => work.id), hiddenFromHome: false })
      setHiddenWorks((current) => current?.filter((item) => !works.includes(item)) ?? null)
      refreshData()
      showToast({ kind: 'info', message: works.length === 1 ? 'Obra visível na Home' : 'Todas as obras estão visíveis na Home' })
    } catch (error) { showToast({ kind: 'error', message: mapDomainError(error) }) } finally { setBusy(false) }
  }

  const hidden = hiddenWorks?.length ?? 0
  return <>
    <SettingsHeading title="Biblioteca e Home" description="Os dados das suas obras e o que aparece na Home." />
    <SettingsGroup title="Dados das obras">
      <SettingRow id="enrichment" title="Completar gêneros e sinopses" description={enrichmentDescription(enrichment)}>
        <Button variant={enrichment?.supported ? 'primary' : 'secondary'} disabled={!enrichment?.supported} onClick={() => setDialog('enrichment')}>Buscar dados</Button>
      </SettingRow>
    </SettingsGroup>
    <SettingsGroup title="Home">
      <SettingRow id="home-sections" title="Seções da Home" description="Escolha a ordem, o que aparece e quais coleções ficam fixadas."><Button onClick={() => setDialog('home')}>Organizar</Button></SettingRow>
      <SettingRow id="hidden-works" title="Obras ocultas da Home" description={hidden ? `${hidden} ${hidden === 1 ? 'obra oculta' : 'obras ocultas'}. Elas continuam na Biblioteca.` : 'Nenhuma obra está oculta.'}><Button disabled={!hidden} onClick={() => setDialog('hidden')}>Gerenciar</Button></SettingRow>
    </SettingsGroup>
    <EnrichmentDialog open={dialog === 'enrichment'} onClose={close} />
    <HomeCustomizationDialog open={dialog === 'home'} onClose={close} />
    <Dialog open={dialog === 'hidden'} title="Obras ocultas da Home" description="Mostrar uma obra só muda a Home; nenhum outro dado é alterado." busy={busy} onClose={() => { if (!busy) close() }} footer={<><Button disabled={busy} onClick={close}>Fechar</Button>{hidden > 1 && <Button variant="primary" disabled={busy} onClick={() => void show(hiddenWorks ?? [])}>Mostrar todas na Home</Button>}</>}>
      <div className="hidden-home-list">{hidden ? hiddenWorks!.map((work) => <article key={work.id}><div><strong title={work.title}>{work.title}</strong><span>{STATUS_LABELS[work.userStatus]}</span></div><Button disabled={busy} onClick={() => void show([work])}>Mostrar na Home</Button></article>) : <p className="muted-copy">Nenhuma obra está oculta da Home.</p>}</div>
    </Dialog>
  </>
}
