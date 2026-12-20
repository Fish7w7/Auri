import type { Work } from '@shared/contracts'
import { useChapterTracking } from '../../app/chapter-tracking'
import { describeChapterTracking, formatCheckProgress } from '../../lib/chapter-tracking'
import { Button } from '../ui/Button'

/** Situação completa nos detalhes da obra, com verificação individual. */
export function WorkChapterStatus({ work, busy, onReadNext }: { work: Work; busy: boolean; onReadNext(sourceId: string, url: string): void }) {
  const { overview, state, check } = useChapterTracking()
  const tracking = overview.tracking[work.id]
  if (!tracking) return null
  const view = describeChapterTracking(tracking)
  const next = tracking.pending?.kind === 'pending' ? tracking.pending.next : null
  const running = state?.running === true
  const checkingThis = running && (state.workId === work.id || state.workId === null)
  return <section className={`work-chapters work-chapters--${view.tone}`} aria-labelledby="work-chapters-title">
    <div>
      <span id="work-chapters-title">Capítulos pra ler</span>
      <strong>{view.headline}</strong>
      <small>{view.detail}</small>
    </div>
    <div className="work-chapters__actions">
      <span role="status">{checkingThis ? formatCheckProgress(state) : ''}</span>
      {tracking.support === 'verifiable' && <Button aria-disabled={running} onClick={() => { if (!running) check(work.id) }}>Verificar esta obra</Button>}
      {next && <Button variant="primary" disabled={busy} onClick={() => onReadNext(tracking.sourceId, next.url)}>Ler do {next.label}</Button>}
    </div>
  </section>
}
