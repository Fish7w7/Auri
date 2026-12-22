import { useWorkChapterTracking } from '../../app/chapter-tracking'
import { chapterCountLabel, describeChapterTracking } from '../../lib/chapter-tracking'

/** Contagem curta de uma obra. Nos cartões, estados sem contagem ficam de fora para não poluir a grade. */
export function ChapterCount({ workId, compact = false }: { workId: string; compact?: boolean }) {
  const tracking = useWorkChapterTracking(workId)
  const label = chapterCountLabel(tracking)
  if (!tracking || !label || (compact && label.tone === 'muted')) return null
  const detail = describeChapterTracking(tracking).detail
  return <>
    <span className={`chapter-count chapter-count--${label.tone}${label.stale ? ' is-stale' : ''}`} title={detail}>
      {label.text}{label.stale && <span className="chapter-count__alert" aria-hidden="true">!</span>}
      {label.stale && <span className="sr-only"> (a última verificação falhou)</span>}
    </span>
    {/* Ao lado da contagem, fora do destaque; nos cartões o selo fica na capa. */}
    {!compact && tracking.newChapters > 0 && <NewChaptersBadge count={tracking.newChapters} />}
  </>
}

/** Capítulos que chegaram desde a última vez que a obra foi aberta. */
export function NewChaptersBadge({ count, onCover = false }: { count: number; onCover?: boolean }) {
  const title = count === 1 ? '1 capítulo novo desde a última vez que você abriu a obra' : `${count} capítulos novos desde a última vez que você abriu a obra`
  return <span className={`chapter-new${onCover ? ' chapter-new--cover' : ''}`} title={title} aria-label={title}>{count === 1 ? 'novo' : `+${count} novos`}</span>
}

/** Selo na capa dos cartões da Home e da grade. */
export function CoverNewChapters({ workId }: { workId: string }) {
  const count = useWorkChapterTracking(workId)?.newChapters ?? 0
  return count > 0 ? <NewChaptersBadge count={count} onCover /> : null
}
