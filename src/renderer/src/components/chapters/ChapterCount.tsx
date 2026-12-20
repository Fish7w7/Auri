import { useWorkChapterTracking } from '../../app/chapter-tracking'
import { chapterCountLabel, describeChapterTracking } from '../../lib/chapter-tracking'

/** Contagem curta de uma obra. Nos cartões, estados sem contagem ficam de fora para não poluir a grade. */
export function ChapterCount({ workId, compact = false }: { workId: string; compact?: boolean }) {
  const tracking = useWorkChapterTracking(workId)
  const label = chapterCountLabel(tracking)
  if (!tracking || !label || (compact && label.tone === 'muted')) return null
  const detail = describeChapterTracking(tracking).detail
  return <span className={`chapter-count chapter-count--${label.tone}${label.stale ? ' is-stale' : ''}`} title={detail}>
    {label.text}{label.stale && <span className="chapter-count__alert" aria-hidden="true">!</span>}
    {label.stale && <span className="sr-only"> (a última verificação falhou)</span>}
  </span>
}
