import { useCallback, useEffect, useState } from 'react'
import { useShortcutScope } from '../app/keyboard-shortcuts'
import { navigateBack } from '../app/navigation'
import { RetrospectiveFilm } from '../components/retrospective/RetrospectiveFilm'
import { Button } from '../components/ui/Button'
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States'
import { tellRetrospective, type RetrospectiveStory } from '../lib/retrospective'
import { loadRetrospectiveArt, type RetrospectiveArt } from '../lib/retrospective-art'

type Loaded = { state: 'loading' | 'empty' | 'error' } | { state: 'ready'; story: RetrospectiveStory; art: RetrospectiveArt }

export function RetrospectivePage({ year }: { year: number }) {
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' })
  const [run, setRun] = useState(0)
  const [attempt, setAttempt] = useState(0)
  useShortcutScope({ escape: navigateBack })
  useEffect(() => {
    let active = true
    const load = async (): Promise<Loaded> => {
      const data = await window.auri.library.retrospective({ year })
      if (!data) return { state: 'empty' }
      const story = tellRetrospective(data)
      return { state: 'ready', story, art: await loadRetrospectiveArt(story, data.coverWorks) }
    }
    void load().catch((): Loaded => ({ state: 'error' })).then((next) => { if (active) setLoaded(next) })
    return () => { active = false }
  }, [attempt, year])
  const replay = useCallback(() => setRun((value) => value + 1), [])

  if (loaded.state === 'ready') return <RetrospectiveFilm key={run} story={loaded.story} art={loaded.art} onReplay={replay} onClose={navigateBack} />
  return <div className="page">
    {loaded.state === 'loading' && <LoadingState label={`Relembrando ${year}…`} />}
    {loaded.state === 'error' && <ErrorState title="Não foi possível montar a retrospectiva." onRetry={() => { setLoaded({ state: 'loading' }); setAttempt((value) => value + 1) }} />}
    {loaded.state === 'empty' && <EmptyState title={`Ainda não há uma retrospectiva de ${year}.`} description="Ela aparece quando há pelo menos 30 capítulos lidos em três obras no ano." action={<Button onClick={navigateBack}>Voltar</Button>} />}
  </div>
}
