import { ACCUMULATED_CHAPTERS } from '@shared/chapter-tracking'
import { useChapterTracking } from '../../app/chapter-tracking'
import { navigate, navigateToWork } from '../../app/navigation'
import { formatCheckTime } from '../../lib/chapter-tracking'
import { Button } from '../ui/Button'
import { ChapterCheckButton } from './ChapterCheckButton'
import { ChapterFailures } from './ChapterFailures'

export const ACCUMULATED_LIBRARY_PATH = `/library/chapters/${ACCUMULATED_CHAPTERS}`

export function HomeChapterBar() {
  const { overview, state } = useChapterTracking()
  const { accumulated, checkedAt } = overview
  const running = state?.running === true
  return <section className="home-chapters" aria-label="Capítulos pra ler">
    <ChapterCheckButton />
    {accumulated > 0
      ? <Button variant="primary" icon="library" onClick={() => navigate(ACCUMULATED_LIBRARY_PATH)}>{`Ver ${accumulated} ${accumulated === 1 ? 'obra' : 'obras'} com ${ACCUMULATED_CHAPTERS}+ capítulos`}</Button>
      : checkedAt && <span className="home-chapters__note">Nenhuma obra com {ACCUMULATED_CHAPTERS}+ capítulos pra ler</span>}
    {!running && <span className="home-chapters__note">{checkedAt ? `Verificado ${formatCheckTime(checkedAt)}` : 'Ainda não verificado'}</span>}
    {!running && <ChapterFailures onOpenWork={(workId) => navigateToWork(workId, 'home')} />}
  </section>
}
