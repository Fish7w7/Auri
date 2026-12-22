import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { ChapterCheckState, ChapterOverview, ChapterTracking } from '@shared/chapter-tracking'
import { useToast } from '../components/ui/Toast'
import { mapDomainError } from '../lib/format'
import { dispatchDataChanged, subscribeToDataChanges } from './data-changes'

const POLL_INTERVAL_MS = 500

export const EMPTY_CHAPTER_OVERVIEW: ChapterOverview = { tracking: {}, accumulated: 0, checkedAt: null, failures: [], notPermitted: [], unchecked: 0, withNew: 0, automaticCheckAt: null }

interface ChapterTrackingValue {
  overview: ChapterOverview
  state: ChapterCheckState | null
  /** Sem \`workId\`, verifica todas as obras acompanhadas. */
  check(workId?: string): void
  /** A obra foi aberta: os capítulos conhecidos deixam de ser novos. */
  acknowledge(workId: string): void
}

export const ChapterTrackingContext = createContext<ChapterTrackingValue>({ overview: EMPTY_CHAPTER_OVERVIEW, state: null, check() {}, acknowledge() {} })

export function useChapterTracking(): ChapterTrackingValue {
  return useContext(ChapterTrackingContext)
}

export function useWorkChapterTracking(workId: string): ChapterTracking | undefined {
  return useContext(ChapterTrackingContext).overview.tracking[workId]
}

/**
 * Uma única cópia da situação salva para Home, Biblioteca, detalhes e busca. Recarrega quando o
 * progresso muda (Desktop ou extensão) e acompanha a verificação em curso em qualquer tela.
 */
export function ChapterTrackingProvider({ children }: { children: ReactNode }) {
  const { showToast } = useToast()
  const [overview, setOverview] = useState(EMPTY_CHAPTER_OVERVIEW)
  const [state, setState] = useState<ChapterCheckState | null>(null)
  const revision = useRef(0)
  const running = state?.running === true

  const load = useCallback(() => {
    const current = ++revision.current
    void window.auri.chapters.overview().then((next) => { if (current === revision.current) setOverview(next) }, () => undefined)
  }, [])

  useEffect(() => {
    load()
    void window.auri.chapters.checkState().then((current) => setState((known) => known ?? current), () => undefined)
    const removeData = subscribeToDataChanges(load)
    // Verificação iniciada fora desta tela, como a automática: acompanha o progresso e recarrega no fim.
    const removeChecks = window.auri.desktopCommands.onChaptersChanged((next) => {
      setState(next)
      if (!next.running) dispatchDataChanged()
    })
    return () => { removeData(); removeChecks() }
  }, [load])

  useEffect(() => {
    if (!running) return
    let active = true
    const timer = window.setInterval(() => {
      void window.auri.chapters.checkState().then((next) => {
        if (!active) return
        setState(next)
        // Novos resultados mudam contagens, filtros e ordenação em todas as telas.
        if (!next.running) dispatchDataChanged()
      }, () => undefined)
    }, POLL_INTERVAL_MS)
    return () => { active = false; window.clearInterval(timer) }
  }, [running])

  const check = useCallback((workId?: string) => {
    void window.auri.chapters.check(workId ? { workId } : {}).then((next) => {
      setState(next)
      if (!next.running) dispatchDataChanged()
    }, (error) => showToast({ kind: 'error', message: mapDomainError(error) }))
  }, [showToast])

  const newByWork = useRef<Record<string, number>>({})
  newByWork.current = Object.fromEntries(Object.entries(overview.tracking).map(([workId, item]) => [workId, item.newChapters]))
  const acknowledge = useCallback((workId: string) => {
    if (!newByWork.current[workId]) return
    void window.auri.chapters.acknowledge({ workId }).then(load, () => undefined)
  }, [load])

  const value = useMemo(() => ({ overview, state, check, acknowledge }), [acknowledge, check, overview, state])
  return <ChapterTrackingContext.Provider value={value}>{children}</ChapterTrackingContext.Provider>
}
