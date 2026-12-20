import { useChapterTracking } from '../../app/chapter-tracking'
import { formatCheckProgress } from '../../lib/chapter-tracking'
import { Button } from '../ui/Button'

/** Verifica todas as obras; mostra o andamento de uma verificação iniciada em qualquer tela. */
export function ChapterCheckButton() {
  const { state, check } = useChapterTracking()
  const running = state?.running === true
  return <span className="chapter-check">
    <Button aria-disabled={running} onClick={() => { if (!running) check() }}>Verificar capítulos</Button>
    <span className="chapter-check__progress" role="status">{running ? formatCheckProgress(state) : ''}</span>
  </span>
}
