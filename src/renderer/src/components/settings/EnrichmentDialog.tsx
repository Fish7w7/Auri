import { useCallback, useEffect, useState } from 'react'
import type { EnrichmentState } from '@shared/enrichment'
import { useAppContext } from '../../app/app-context'
import { groupChapterFailures } from '../../lib/chapter-tracking'
import { mapDomainError } from '../../lib/format'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { useToast } from '../ui/Toast'

const POLL_INTERVAL_MS = 400
const count = (total: number) => `${total} ${total === 1 ? 'obra' : 'obras'}`

/** Busca nas fontes, mostra o que encontrou e só grava o que a pessoa deixar marcado. */
export function EnrichmentDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  const { refreshData } = useAppContext()
  const { showToast } = useToast()
  const [state, setState] = useState<EnrichmentState | null>(null)
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set())
  const [saving, setSaving] = useState(false)
  const running = state?.phase === 'running'

  useEffect(() => {
    if (!open) return
    setState(null); setExcluded(new Set())
    void window.auri.enrichment.start().then(setState, (error) => { showToast({ kind: 'error', message: mapDomainError(error) }); onClose() })
  }, [open, onClose, showToast])
  useEffect(() => {
    if (!open || !running) return
    const timer = window.setInterval(() => void window.auri.enrichment.state().then(setState, () => undefined), POLL_INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [open, running])

  const close = useCallback(() => {
    if (saving) return
    if (running) void window.auri.enrichment.cancel().catch(() => undefined)
    onClose()
  }, [onClose, running, saving])
  const selected = state?.proposals.filter((proposal) => !excluded.has(proposal.workId)) ?? []
  const apply = async () => {
    setSaving(true)
    try {
      const { updated } = await window.auri.enrichment.apply({ workIds: selected.map((proposal) => proposal.workId) })
      refreshData()
      showToast({ kind: 'success', message: `Dados completados em ${count(updated)}.` })
      onClose()
    } catch (error) { showToast({ kind: 'error', message: mapDomainError(error) }) } finally { setSaving(false) }
  }

  const failures = state ? groupChapterFailures(state.failures.map((failure) => ({ ...failure, sourceName: '', hasPrevious: false }))) : []
  const nothing = state?.phase !== 'running' && state !== null && !state.proposals.length
  return <Dialog open={open} title="Completar dados das obras" size="large" busy={saving} onClose={close}
    description={running || !state ? 'Lendo gêneros e sinopses nas páginas das suas fontes. Nada é alterado antes de você revisar.' : nothing ? 'As fontes não têm nada novo para completar.' : 'Só campos vazios serão preenchidos. Desmarque o que não quiser.'}
    footer={running
      ? <><Button onClick={close}>Cancelar</Button>{state.proposals.length > 0 && <Button variant="primary" onClick={() => void window.auri.enrichment.cancel().then(setState, () => undefined)}>Parar e revisar</Button>}</>
      : <><Button disabled={saving} onClick={close}>{nothing ? 'Fechar' : 'Cancelar'}</Button>{!nothing && <Button variant="primary" disabled={saving || !selected.length} onClick={() => void apply()}>{saving ? 'Salvando…' : `Completar ${count(selected.length)}`}</Button>}</>}>
    {running && <div className="enrichment-progress">
      <div className="update-progress" role="progressbar" aria-label="Obras consultadas" aria-valuemin={0} aria-valuemax={state.total} aria-valuenow={state.done}><div style={{ width: `${state.total ? state.done / state.total * 100 : 0}%` }} /></div>
      <p role="status">{state.done} de {count(state.total)} consultadas, {state.proposals.length} com dados novos</p>
    </div>}
    {!running && state && state.proposals.length > 0 && <div className="enrichment-list">
      <label className="enrichment-list__all"><input type="checkbox" checked={!excluded.size} ref={(input) => { if (input) input.indeterminate = excluded.size > 0 && selected.length > 0 }} onChange={(event) => setExcluded(event.target.checked ? new Set() : new Set(state.proposals.map((proposal) => proposal.workId)))} /><span>{selected.length} de {count(state.proposals.length)} selecionadas</span></label>
      {state.proposals.map((proposal) => <label key={proposal.workId} className="enrichment-item">
        <input type="checkbox" checked={!excluded.has(proposal.workId)} onChange={(event) => setExcluded((current) => { const next = new Set(current); if (event.target.checked) next.delete(proposal.workId); else next.add(proposal.workId); return next })} />
        <span><strong>{proposal.title}</strong>{proposal.genres.length > 0 && <em>{proposal.genres.join(', ')}</em>}{proposal.description && <small>{proposal.description}</small>}</span>
      </label>)}
    </div>}
    {!running && failures.length > 0 && <div className="enrichment-failures">{failures.map((group) => <p key={group.id}><strong>{group.title}: {count(group.works.length)}.</strong> {group.works.slice(0, 3).map((work) => work.title).join(', ')}{group.works.length > 3 ? ` e mais ${group.works.length - 3}` : ''}</p>)}</div>}
  </Dialog>
}
