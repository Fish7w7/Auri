import { useEffect, useId, useRef, useState } from 'react'
import type { FirstStepsProgress } from '@shared/contracts'
import { useAppContext } from '../../app/app-context'
import { subscribeToDataChanges } from '../../app/data-changes'
import { navigate } from '../../app/navigation'
import { SettingRow } from '../settings/SettingRow'
import { Button, IconButton } from '../ui/Button'
import { ConfirmDialog } from '../ui/Dialog'
import { Icon } from '../ui/Icon'

const TASKS = [
  { id: 'workAdded', title: 'Adicionar a primeira obra', description: 'Cadastre uma obra para acompanhar sua leitura.' },
  { id: 'sourceAdded', title: 'Cadastrar uma fonte de leitura', description: 'Salve o endereço de leitura na seção Fontes de uma obra.' },
  { id: 'backupCreated', title: 'Criar um backup da biblioteca', description: 'Salve uma cópia da biblioteca em Backup e dados.' }
] as const

type TaskId = (typeof TASKS)[number]['id']

function useFirstStepsActions(inSettings = false) {
  const { openAddWork, openWorkSource, summary } = useAppContext()
  const [busy, setBusy] = useState(false)
  const addSource = async () => {
    if (busy) return
    setBusy(true)
    try {
      const [work] = await window.auri.library.query({ sort: 'created_desc', limit: 1 })
      if (work) openWorkSource(work.id)
      else openAddWork()
    } catch {
      navigate('/library')
    } finally { setBusy(false) }
  }
  return {
    workAdded: { label: 'Adicionar obra', run: openAddWork },
    sourceAdded: {
      label: summary.total ? 'Adicionar fonte' : inSettings ? 'Abrir Biblioteca' : 'Adicionar obra',
      run: () => { if (inSettings && !summary.total) navigate('/library'); else void addSource() }
    },
    backupCreated: { label: 'Abrir backups', run: () => navigate('/settings/backup-data') }
  } satisfies Record<TaskId, { label: string; run(): void }>
}

export function FirstStepsCard({ libraryEmpty = false }: { libraryEmpty?: boolean }) {
  const { settings } = useAppContext()
  const [progress, setProgress] = useState<FirstStepsProgress | null>()
  const [confirm, setConfirm] = useState(false)
  const [expanded, setExpanded] = useState<TaskId | null>(null)
  const id = useId()
  const dismissed = useRef(false)
  const eligible = settings.firstSteps !== null
  const actions = useFirstStepsActions()

  useEffect(() => {
    if (!eligible) return
    let revision = 0
    const load = () => {
      const current = ++revision
      void window.auri.settings.getFirstSteps().then((next) => {
        if (revision === current && !dismissed.current) setProgress(next)
      }).catch(() => {
        if (revision === current && !dismissed.current) setProgress((previous) => previous ?? null)
      })
    }
    load()
    const unsubscribe = subscribeToDataChanges(load)
    return () => { revision += 1; unsubscribe() }
  }, [eligible])

  if (!eligible || !progress || progress.dismissed) return null
  const done = TASKS.filter(({ id }) => progress[id]).length
  if (done === TASKS.length) return null
  const openTask = expanded
  return <section className="first-steps-card" aria-labelledby="first-steps-title">
    <div className="first-steps-card__heading">
      <h2 id="first-steps-title">Primeiros Passos</h2>
      <span role="status">{done} de {TASKS.length} concluídas</span>
      <IconButton icon="x-circle" label="Dispensar Primeiros Passos" onClick={() => setConfirm(true)} />
    </div>
    <ul className="first-steps-card__tasks">
      {TASKS.map((task) => {
        const panelId = `${id}-${task.id}`
        const showAction = !libraryEmpty || task.id === 'backupCreated'
        const description = libraryEmpty && task.id === 'sourceAdded'
          ? 'Depois de adicionar uma obra, salve o endereço de leitura na seção Fontes.'
          : task.description
        return <li key={task.id}>
          <button type="button" className="first-steps-card__task" aria-expanded={openTask === task.id} aria-controls={panelId}
            onClick={() => setExpanded(openTask === task.id ? null : task.id)}>
            <Icon name={progress[task.id] ? 'check' : openTask === task.id ? 'chevron-down' : 'chevron-right'} />
            <span>{task.title}</span>{progress[task.id] && <span className="sr-only">, concluída</span>}
          </button>
          <div id={panelId} hidden={openTask !== task.id}>
            <div className="first-steps-card__action">
              <p>{description}</p>
              {showAction && <Button onClick={actions[task.id].run}>{actions[task.id].label}</Button>}
            </div>
          </div>
        </li>
      })}
    </ul>
    <ConfirmDialog open={confirm} title="Dispensar Primeiros Passos?" description="Você poderá consultar as orientações em Configurações."
      confirmLabel="Dispensar" onClose={() => setConfirm(false)} onConfirm={async () => {
        const updated = await window.auri.settings.dismissFirstSteps()
        dismissed.current = true
        setConfirm(false)
        setProgress(updated)
        requestAnimationFrame(() => document.querySelector<HTMLElement>('.home-page h1')?.focus())
      }} />
  </section>
}

export function FirstStepsSettings() {
  const actions = useFirstStepsActions(true)
  return <div className="settings-group__body">
    {TASKS.map(({ id, title, description }) => <SettingRow key={id} title={title} description={description}>
      <Button onClick={actions[id].run}>{actions[id].label}</Button>
    </SettingRow>)}
  </div>
}
