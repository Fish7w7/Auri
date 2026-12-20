import { useEffect, useId, useRef, useState } from 'react'
import { useChapterTracking } from '../../app/chapter-tracking'
import { CHAPTER_FAILURE_LABELS } from '../../lib/chapter-tracking'

/** Obras que não puderam ser verificadas, recolhidas atrás de uma ação discreta. */
export function ChapterFailures({ onOpenWork }: { onOpenWork(workId: string): void }) {
  const { overview } = useChapterTracking()
  const [open, setOpen] = useState(false)
  const id = useId()
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const closeOutside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', closeOutside)
    return () => document.removeEventListener('pointerdown', closeOutside)
  }, [open])
  const { failures, notPermitted } = overview
  if (!failures.length && !notPermitted.length) return null
  const label = failures.length
    ? `${failures.length} não ${failures.length === 1 ? 'verificada' : 'verificadas'}`
    : `${notPermitted.length} sem verificação automática`
  return <div className="chapter-failures" ref={root} onKeyDown={(event) => {
    if (event.key !== 'Escape' || !open) return
    event.stopPropagation()
    setOpen(false)
    root.current?.querySelector<HTMLElement>('.chapter-failures__toggle')?.focus()
  }}>
    <button type="button" className="chapter-failures__toggle" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>{label}<span aria-hidden="true">{open ? '▴' : '▾'}</span></button>
    <div id={id} className="chapter-failures__panel" hidden={!open}>
      {failures.length > 0 && <ul>
        {failures.map((failure) => <li key={failure.workId}>
          <button type="button" onClick={() => onOpenWork(failure.workId)}>{failure.title}</button>
          <span>{failure.sourceName}: {CHAPTER_FAILURE_LABELS[failure.reason]}{failure.hasPrevious ? '. O resultado anterior continua visível.' : '.'}</span>
        </li>)}
      </ul>}
      {notPermitted.length > 0 && <p>{notPermitted.length === 1 ? '1 obra usa' : `${notPermitted.length} obras usam`} {[...new Set(notPermitted.map((item) => item.sourceName))].join(', ')}, que não autoriza consultas por aplicativos.</p>}
    </div>
  </div>
}
