import type { Work } from '@shared/contracts'
import { ChapterCount } from '../chapters/ChapterCount'
import { formatChapter, formatRelativeDate } from '../../lib/format'
import { WorkActions } from './WorkActions'
import { WorkCover } from './WorkCover'
import { WorkStatusBadge } from './WorkStatusBadge'

interface Props {
  work: Work
  onOpen(work: Work): void
  onFavorite(work: Work): void
  onIncrement(work: Work): void
  onTrash(work: Work): void
  onRemoveFromCollection?(work: Work): void
  selectionMode?: boolean
  selected?: boolean
  onSelect?(work: Work, extendRange: boolean): void
}

export function WorkListRow({ work, onOpen, onFavorite, onIncrement, onTrash, onRemoveFromCollection, selectionMode = false, selected = false, onSelect }: Props) {
  const activate = () => { if (!selectionMode) onOpen(work) }
  return (
    <article data-work-id={work.id} className={`work-list-row ${selectionMode ? 'is-selection-mode' : ''} ${selected ? 'is-selected' : ''}`} onClick={selectionMode ? (event) => onSelect?.(work, event.shiftKey) : undefined}>
      <button className="work-list-row__open" onClick={activate} aria-pressed={selectionMode ? selected : undefined} aria-label={selectionMode ? `${selected ? 'Desmarcar' : 'Selecionar'} ${work.title}` : `Abrir ${work.title}`}>
        {selectionMode && <span className="work-selection-indicator" aria-hidden="true">{selected ? '✓' : ''}</span>}
        <WorkCover work={work} compact /><span><strong>{work.title}</strong><small>{work.mediaType.replace('_', ' ')}</small></span>
      </button>
      <span>{formatChapter(work.lastReadChapter?.label)}</span>
      <span className="work-list-row__chapters"><ChapterCount workId={work.id} /></span>
      <WorkStatusBadge status={work.userStatus} />
      <span className="work-list-row__date">{formatRelativeDate(work.lastReadAt)}</span>
      {!selectionMode && <WorkActions work={work} onFavorite={onFavorite} onIncrement={onIncrement} onTrash={onTrash} onRemoveFromCollection={onRemoveFromCollection} />}
    </article>
  )
}
