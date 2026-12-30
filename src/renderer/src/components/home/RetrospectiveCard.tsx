import { useEffect, useState } from 'react'
import type { RetrospectiveWork } from '@shared/contracts'
import { retrospectiveSeason } from '@shared/retrospective'
import { useAppContext } from '../../app/app-context'
import { navigate } from '../../app/navigation'
import { useSaveSettings } from '../../hooks/use-save-settings'
import { pluralize } from '../../lib/format'
import { Button, IconButton } from '../ui/Button'
import { useToast } from '../ui/Toast'
import { WorkCover } from '../work/WorkCover'

interface Teaser { year: number; chapters: number; works: number; covers: RetrospectiveWork[] }
/** Guardado entre visitas: ao voltar, a Home já nasce com o card e não empurra as capas. */
let remembered: Teaser | null = null

export function RetrospectiveCard() {
  const { settings } = useAppContext()
  const save = useSaveSettings()
  const { showToast } = useToast()
  const year = retrospectiveSeason(new Date())
  const visible = year !== null && settings.retrospectiveDismissedYear !== year
  const [teaser, setTeaser] = useState(remembered)

  useEffect(() => {
    if (!visible) return
    let active = true
    // Sem retrospectiva para mostrar, a Home continua igual.
    void window.auri.library.retrospective({ year }).then((data) => {
      remembered = data && { year, chapters: data.chapters, works: data.works.length, covers: [...data.works].sort((left, right) => right.chapters - left.chapters).slice(0, 5) }
      if (active) setTeaser(remembered)
    }, () => undefined)
    return () => { active = false }
  }, [visible, year])

  if (!visible || teaser?.year !== year) return null
  const dismiss = () => {
    save({ retrospectiveDismissedYear: year })
    showToast({
      kind: 'info', message: 'Retrospectiva retirada da Home. Ela continua em Estatísticas.', dedupeKey: 'retrospective-dismissed',
      action: { label: 'Desfazer', onClick: async () => save({ retrospectiveDismissedYear: null }) }
    })
  }
  return <section className="retrospective-card" aria-labelledby="retrospective-card-title">
    <div className="retrospective-card__copy">
      <h2 id="retrospective-card-title">Seu {year} no Auri</h2>
      <p>{pluralize(teaser.chapters, 'capítulo', 'capítulos')}, {pluralize(teaser.works, 'obra', 'obras')} e um palpite: qual foi a sua obra do ano?</p>
      <Button variant="primary" onClick={() => navigate(`/retrospective/${year}`)}>Ver retrospectiva</Button>
    </div>
    <div className="retrospective-card__covers" aria-hidden="true">{teaser.covers.map((work) => <WorkCover key={work.id} work={work} />)}</div>
    <IconButton icon="x-circle" label="Tirar da Home" onClick={dismiss} />
  </section>
}
