import { useCallback, useEffect, useMemo, useState } from 'react'
import { useChapterTracking, useWorkChapterTracking } from '../app/chapter-tracking'
import type { ReadingHistory, Source, UserStatus, Work, WorkDetails } from '@shared/contracts'
import { useAppContext } from '../app/app-context'
import { navigate, navigateFromWork } from '../app/navigation'
import { getWorkReturnTarget } from '../app/navigation-session'
import { CoverDialog } from '../components/work/CoverDialog'
import { ProgressDialog } from '../components/work/ProgressDialog'
import { RelationDialog, type RelationKind } from '../components/work/RelationDialog'
import { SourceDialog } from '../components/work/SourceDialog'
import { WorkCover } from '../components/work/WorkCover'
import { WorkChapterStatus } from '../components/chapters/WorkChapterStatus'
import { WorkEditorDialog } from '../components/work/WorkEditorDialog'
import { MetadataRefreshDialog } from '../components/work/MetadataRefreshDialog'
import { WorkMergeDialog } from '../components/work/WorkMergeDialog'
import { Button, IconButton } from '../components/ui/Button'
import { ConfirmDialog, Dialog } from '../components/ui/Dialog'
import { KeyboardMenu } from '../components/ui/KeyboardMenu'
import { ErrorState } from '../components/ui/States'
import { useToast } from '../components/ui/Toast'
import { Select } from '../components/ui/Select'
import { MEDIA_TYPE_LABELS, PUBLICATION_LABELS, STATUS_LABELS, describeProgressChange, mapDomainError } from '../lib/format'
import { createAmbience } from '../lib/cover-ambience'
import { selectResumeSource } from '../lib/source-selection'
import { useReadingResume } from '../hooks/use-reading-resume'
import { BrandMark } from '../components/shell/BrandMark'
import { subscribeToDataChanges } from '../app/data-changes'
import { consumeSourceFix, subscribeToSourceFix } from '../app/source-fix'
import { groupHistoryBursts } from '@shared/progress-burst'
import type { SeriesPage } from '@shared/series-page'
import type { WorkCommand } from '../lib/quick-search'

const SOURCE_STATUS = { active: 'Ativa', unavailable: 'Indisponível', archived: 'Arquivada' }
const LANGUAGES: Record<string, string> = { 'pt-BR': 'Português', pt: 'Português', en: 'Inglês', es: 'Espanhol', ja: 'Japonês', ko: 'Coreano', zh: 'Chinês', other: 'Outro' }
const CREATOR_ROLES: Record<string, string> = { author: 'Autores', artist: 'Artistas', story: 'História', original_creator: 'Criadores originais', other: 'Outros' }
const COUNTRIES: Record<string, string> = { KR: 'Coreia do Sul', JP: 'Japão', CN: 'China', BR: 'Brasil', US: 'Estados Unidos' }

export function WorkPage({ id, onInitialReady, command, onCommandHandled }: {
  id: string
  onInitialReady?: () => void
  command?: WorkCommand
  onCommandHandled?(): void
}) {
  const [details, setDetails] = useState<WorkDetails | null>(null)
  const [pageState, setPageState] = useState<'loading' | 'ready' | 'not-found' | 'error'>('loading')
  const [history, setHistory] = useState<ReadingHistory[]>([])
  const [historyError, setHistoryError] = useState(false)
  const [historyLimit, setHistoryLimit] = useState(20)
  const [dialog, setDialog] = useState<'edit' | 'progress' | 'source' | 'cover' | 'metadata' | null>(null)
  const [relation, setRelation] = useState<RelationKind | null>(null)
  const [collectionsOpen, setCollectionsOpen] = useState(false)
  const [editingSource, setEditingSource] = useState<Source | null>(null)
  const [seriesPages, setSeriesPages] = useState<Record<string, SeriesPage>>({})
  const [deleteSource, setDeleteSource] = useState<Source | null>(null)
  const [trashOpen, setTrashOpen] = useState(false)
  const [mergeOpen, setMergeOpen] = useState(false)
  const [ambience, setAmbience] = useState<string | null>(null)
  const updateAmbience = useCallback((cover: HTMLImageElement | null) => setAmbience(cover && createAmbience(cover)), [])
  const { refreshData } = useAppContext()
  const { showToast } = useToast()
  const returnTarget = getWorkReturnTarget(id)

  const loadDetails = useCallback(async () => {
    try { setDetails(await window.auri.works.getDetails({ workId: id })); setPageState('ready') }
    catch (error) { const code = typeof error === 'object' && error && 'error' in error ? (error as { error?: { code?: string } }).error?.code : ''; setPageState(code === 'WORK_NOT_FOUND' ? 'not-found' : 'error') }
  }, [id])
  const loadHistory = useCallback(async () => { try { setHistory(await window.auri.progress.history({ workId: id })); setHistoryError(false) } catch { setHistoryError(true) } }, [id])
  const reload = useCallback(() => { refreshData() }, [refreshData])
  const resume = useReadingResume(reload)
  useEffect(() => { setPageState('loading'); void loadDetails(); void loadHistory() }, [loadDetails, loadHistory])
  // Abrir a obra conta como ter visto os capítulos que chegaram; o selo “novo” some.
  const { acknowledge } = useChapterTracking()
  const newChapters = useWorkChapterTracking(id)?.newChapters ?? 0
  useEffect(() => { if (newChapters > 0) acknowledge(id) }, [acknowledge, id, newChapters])
  useEffect(() => subscribeToDataChanges(() => { void loadDetails(); void loadHistory() }, id), [id, loadDetails, loadHistory])
  const sourceList = details?.sources
  useEffect(() => {
    if (!sourceList) return
    let current = true
    window.auri.sources.seriesPages({ workId: id }).then((pages) => { if (current) setSeriesPages(pages) }).catch(() => undefined)
    return () => { current = false }
  }, [id, sourceList])
  // “Corrigir endereço” vindo de outra tela abre a edição daquela fonte.
  useEffect(() => {
    if (!sourceList) return
    const openPending = () => {
      const sourceId = consumeSourceFix()
      const source = sourceId ? sourceList.find((candidate) => candidate.id === sourceId) : undefined
      if (!source) return
      setEditingSource(source)
      setDialog('source')
    }
    openPending()
    return subscribeToSourceFix(openPending)
  }, [sourceList])
  useEffect(() => {
    if (pageState !== 'loading') onInitialReady?.()
  }, [onInitialReady, pageState])
  useEffect(() => {
    if (!command || pageState === 'loading') return
    onCommandHandled?.()
    if (pageState !== 'ready' || !details || details.work.deletedAt) return
    if (command === 'history') {
      const section = document.getElementById('work-history')
      section?.focus({ preventScroll: true })
      section?.scrollIntoView({ block: 'start' })
    } else setDialog(command)
  }, [command, details, onCommandHandled, pageState])

  const bestSource = selectResumeSource(details?.sources ?? [])
  const historyEntries = useMemo(() => groupHistoryBursts(history), [history])

  if (pageState === 'loading') return <WorkSkeleton />
  if (pageState === 'not-found') return <div className="page"><ErrorState title="Esta obra não foi encontrada." description="O endereço pode estar antigo ou a obra pode ter sido excluída permanentemente." onRetry={() => navigateFromWork(id)} /></div>
  if (pageState === 'error' || !details) return <div className="page"><ErrorState title="Não foi possível carregar esta obra." description="Seus dados permanecem seguros no dispositivo." onRetry={() => void loadDetails()} /></div>
  const work = details.work

  if (work.deletedAt) return <div className="page trashed-work-state"><BrandMark large /><h1>Esta obra está na Lixeira.</h1><p>O progresso, o histórico, as fontes e as notas continuam preservados.</p><div><Button onClick={() => navigateFromWork(id)}>Voltar à {returnTarget.label}</Button><Button variant="primary" onClick={async () => { try { await window.auri.works.restore({ workId: work.id }); showToast({ kind: 'success', message: `“${work.title}” foi restaurada.` }); reload() } catch (error) { showToast({ kind: 'error', message: mapDomainError(error) }) } }}>Restaurar</Button></div></div>

  const originalAlias = details.aliases.find((alias) => alias.kind === 'original') ?? details.aliases[0]
  const numericProgress = work.lastReadChapter?.number != null
  const syncedReference = details.externalRefs.find((reference) => reference.provider === 'anilist')

  async function updateFavorite() {
    const previous = details!
    const favorite = !work.favorite
    setDetails({ ...details!, work: { ...work, favorite } })
    try { await window.auri.works.update({ id: work.id, favorite }); refreshData() }
    catch (error) { setDetails(previous); showToast({ kind: 'error', message: mapDomainError(error) }) }
  }
  async function updateStatus(userStatus: UserStatus) {
    const previous = details!
    setDetails({ ...details!, work: { ...work, userStatus } })
    try { await window.auri.works.update({ id: work.id, userStatus }); refreshData() }
    catch (error) { setDetails(previous); showToast({ kind: 'error', message: mapDomainError(error) }) }
  }
  async function updateHomeVisibility() {
    const previous = details!
    const hiddenFromHome = !work.hiddenFromHome
    setDetails({ ...details!, work: { ...work, hiddenFromHome } })
    try {
      await window.auri.works.update({ id: work.id, hiddenFromHome })
      refreshData()
      showToast({ kind: 'info', message: hiddenFromHome ? 'Obra ocultada da Home' : 'Obra visível na Home' })
    } catch (error) {
      setDetails(previous)
      showToast({ kind: 'error', message: mapDomainError(error) })
    }
  }
  async function numeric(action: 'increment' | 'decrement') {
    try {
      const result = await window.auri.progress[action]({ workId: work.id })
      if (!result.applied) return
      showToast({ kind: 'success', message: describeProgressChange(result.history), dedupeKey: `progress:${work.id}`, action: { label: 'Desfazer', onClick: async () => { await window.auri.progress.undo({ historyId: result.history.id }); reload(); showToast({ kind: 'info', message: 'Alteração desfeita.' }) } } }); reload()
    } catch (error) { showToast({ kind: 'error', message: mapDomainError(error) }) }
  }
  const openSource = (source: Source) => resume.openSource(source, details.sources)
  async function updateCollection(collectionId: string, checked: boolean) {
    try {
      if (checked) await window.auri.collections.addWork({ workId: work.id, collectionId })
      else await window.auri.collections.removeWork({ workId: work.id, collectionId })
      reload()
    } catch (error) { showToast({ kind: 'error', message: mapDomainError(error) }) }
  }

  return <div className={`page work-page ${ambience ? 'has-ambience' : ''}`}>
    {ambience && <div className="work-ambience" aria-hidden="true" style={{ backgroundImage: `url(${ambience})` }} />}
    <div className="work-page__topbar"><Button variant="ghost" icon="chevron-left" onClick={() => navigateFromWork(id)}>{returnTarget.label}</Button><KeyboardMenu className="work-overflow" label="Mais ações"><button onClick={() => setDialog('edit')}>Editar obra</button>{syncedReference && <button onClick={() => setDialog('metadata')}>Atualizar metadados</button>}<button onClick={() => { setEditingSource(null); setDialog('source') }}>Gerenciar fontes</button><button onClick={() => setDialog('cover')}>Alterar capa</button><button onClick={() => void updateHomeVisibility()}>{work.hiddenFromHome ? 'Mostrar na Home' : 'Ocultar da Home'}</button><button onClick={() => setMergeOpen(true)}>Mesclar com outra obra</button><button className="is-danger" onClick={() => setTrashOpen(true)}>Mover para Lixeira</button></KeyboardMenu></div>

    <header className="work-hero"><WorkCover work={work} onImageChange={updateAmbience} /><div className="work-hero__content"><div className="work-title-line"><div><span className="page-kicker">{MEDIA_TYPE_LABELS[work.mediaType]}</span><h1>{work.title}</h1>{originalAlias && <p className="work-original-title">{originalAlias.name}</p>}</div><IconButton icon="star" className={work.favorite ? 'is-favorite' : ''} label={work.favorite ? 'Remover dos favoritos' : 'Adicionar aos favoritos'} onClick={() => void updateFavorite()} /></div><div className="work-meta-line"><span>{MEDIA_TYPE_LABELS[work.mediaType]}</span>{work.startDate && <span>{work.startDate.slice(0, 4)}</span>}{work.publicationStatus && <span>{PUBLICATION_LABELS[work.publicationStatus]}</span>}{syncedReference && <span title={syncedReference.lastSyncedAt ?? undefined}>AniList</span>}</div><label className="status-select"><span>Status pessoal</span><Select label="Status pessoal" value={work.userStatus} onChange={(value) => void updateStatus(value as UserStatus)} options={Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label }))} /></label></div></header>

    <section className="progress-stage"><div><span>Último capítulo concluído</span><button className="progress-number" onClick={() => setDialog('progress')}>{work.lastReadChapter?.label ?? '—'}</button><small>{work.lastReadAt ? new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium' }).format(new Date(work.lastReadAt)) : 'Ainda sem leitura registrada'}</small></div><div className="progress-controls"><IconButton label={numericProgress ? 'Voltar um capítulo' : 'Este progresso não possui um valor numérico.'} icon="chevron-left" disabled={!numericProgress} onClick={() => void numeric('decrement')} /><Button onClick={() => setDialog('progress')}>Editar</Button><Button variant="primary" disabled={!numericProgress} title={numericProgress ? 'Avançar um capítulo' : 'Este progresso não possui um valor numérico.'} onClick={() => void numeric('increment')}>+1</Button></div><Button className="continue-button" variant="primary" disabled={!bestSource} title={bestSource ? `Abre a página da obra em ${bestSource.name || bestSource.domain}` : undefined} onClick={() => bestSource && void openSource(bestSource)}>Continuar lendo</Button></section>

    <WorkChapterStatus work={work} busy={resume.busy} onReadNext={(sourceId, url) => void resume.openChapter(sourceId, url, work.id)} />

    {!bestSource && <div className="no-source-callout"><div><strong>{details.sources.length === 0 ? 'Nenhuma fonte cadastrada.' : 'Nenhuma fonte ativa disponível para continuar lendo.'}</strong><p>{details.sources.length === 0 ? 'Adicione o site onde você costuma ler esta obra.' : 'Reative uma fonte existente ou adicione uma nova.'}</p></div><Button icon="plus" onClick={() => { setEditingSource(null); setDialog('source') }}>Adicionar fonte</Button></div>}

    <div className="work-content">
      <NoteSection featured title="Onde parei" value={work.lastReadNote ?? ''} placeholder="Registre o ponto exato para retomar." onSave={async (value) => { await window.auri.works.update({ id: work.id, lastReadNote: value || null }); reload() }} />
      <Section title="Sobre">{work.description ? <p className="work-description">{work.description}</p> : <EmptyInline text="Nenhuma descrição cadastrada." action="Adicionar descrição" onClick={() => setDialog('edit')} />}</Section>
      <Section title="Informações"><dl className="work-facts">{groupCreators(details).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}{work.countryCode && <div><dt>Origem</dt><dd>{COUNTRIES[work.countryCode] ?? work.countryCode}</dd></div>}{work.publicationStatus && <div><dt>Publicação</dt><dd>{PUBLICATION_LABELS[work.publicationStatus]}</dd></div>}{work.startDate && <div><dt>Início</dt><dd>{work.startDate}</dd></div>}{work.endDate && <div><dt>Fim</dt><dd>{work.endDate}</dd></div>}{work.rating !== null && <div><dt>Minha nota</dt><dd>{work.rating}/10</dd></div>}</dl>{details.creators.length === 0 && !work.countryCode && !work.publicationStatus && !work.startDate && <EmptyInline text="Nenhuma informação adicional cadastrada." action="Editar obra" onClick={() => setDialog('edit')} />}</Section>
      <Section title="Títulos alternativos" action="Adicionar" onAction={() => setRelation('alias')}><ChipList items={details.aliases.map((alias) => ({ id: alias.id, label: alias.name, hint: alias.kind === 'original' ? 'Original' : 'Alternativo' }))} onRemove={(id) => void removeRelation(() => window.auri.aliases.delete({ aliasId: id }), reload, showToast)} empty="Nenhum título alternativo." /></Section>
      <Section title="Gêneros" action="Adicionar" onAction={() => setRelation('genre')}><ChipList items={details.genres.map((genre) => ({ id: genre.id, label: genre.name }))} onRemove={(genreId) => void removeRelation(() => window.auri.genres.removeFromWork({ workId: work.id, genreId }), reload, showToast)} empty="Nenhum gênero." /></Section>
      <Section title="Minhas tags" action="Adicionar" onAction={() => setRelation('tag')}><ChipList personal items={details.tags.map((tag) => ({ id: tag.id, label: tag.name }))} onRemove={(tagId) => void removeRelation(() => window.auri.tags.removeFromWork({ workId: work.id, tagId }), reload, showToast)} empty="Nenhuma tag pessoal." /></Section>
      <Section title="Creators" action="Adicionar creator" onAction={() => setRelation('creator')}><div className="creator-list">{details.creators.map((creator) => <div key={creator.id}><span>{CREATOR_ROLES[creator.role]?.replace(/s$/, '') ?? creator.role}</span><strong>{creator.name}</strong><button aria-label={`Remover ${creator.name}`} onClick={() => void removeRelation(() => window.auri.creators.delete({ creatorId: creator.id }), reload, showToast)}>×</button></div>)}</div>{details.creators.length === 0 && <p className="inline-empty">Nenhum creator cadastrado.</p>}</Section>
      <Section title="Coleções" action="Gerenciar coleções" onAction={() => setCollectionsOpen(true)}><ChipList personal items={details.collections.map((collection) => ({ id: collection.id, label: collection.name }))} onRemove={(collectionId) => void removeRelation(() => window.auri.collections.removeWork({ workId: work.id, collectionId }), reload, showToast)} empty="Nenhuma coleção associada." /></Section>
      <Section title="Fontes" action="Adicionar fonte" onAction={() => { setEditingSource(null); setDialog('source') }}><div className="source-list">{details.sources.map((source) => <article className={`source-row source-row--${source.status}`} key={source.id}><div className="source-row__main"><div><strong>{source.isPreferred && <span title="Fonte preferida">★ </span>}{source.name || source.domain}</strong><span>{SOURCE_STATUS[source.status]}</span></div><p>{LANGUAGES[source.language ?? ''] ?? source.language ?? 'Idioma não informado'} · {source.domain}</p><SeriesPageNote page={seriesPages[source.id]} />{source.lastUsedAt && <small>Último uso: {new Intl.DateTimeFormat('pt-BR').format(new Date(source.lastUsedAt))}</small>}</div>{seriesPages[source.id] && !seriesPages[source.id].url ? <Button onClick={() => { setEditingSource(source); setDialog('source') }}>Corrigir endereço</Button> : <Button disabled={!source.lastReadUrl && !source.seriesUrl} title={seriesPages[source.id]?.url ? `Abre a página da obra: ${seriesPages[source.id]?.url}` : 'Abre a página da obra nesta fonte'} onClick={() => void openSource(source)}>Abrir obra</Button>}<KeyboardMenu className="source-menu" label={`Ações de ${source.name || source.domain}`}><button onClick={() => { setEditingSource(source); setDialog('source') }}>Editar</button>{!source.isPreferred && source.status === 'active' && <button onClick={() => void sourceAction(() => window.auri.sources.setPreferred({ sourceId: source.id }), 'Fonte definida como preferida.', reload, showToast)}>Definir como preferida</button>}{source.status === 'active' && <button onClick={() => void sourceAction(() => window.auri.sources.markUnavailable({ sourceId: source.id }), 'Fonte marcada como indisponível.', reload, showToast)}>Marcar como indisponível</button>}{source.status !== 'active' && <button onClick={() => void sourceAction(() => window.auri.sources.reactivate({ sourceId: source.id }), 'Fonte reativada.', reload, showToast)}>Reativar</button>}{source.status !== 'archived' && <button onClick={() => void sourceAction(() => window.auri.sources.archive({ sourceId: source.id }), 'Fonte arquivada.', reload, showToast)}>Arquivar</button>}<button className="is-danger" onClick={() => setDeleteSource(source)}>Excluir permanentemente</button></KeyboardMenu></article>)}</div>{details.sources.length === 0 && <p className="inline-empty">Nenhuma fonte cadastrada.</p>}</Section>
      <NoteSection title="Minha nota" value={work.notes ?? ''} placeholder="Escreva suas impressões sobre a obra." onSave={async (value) => { await window.auri.works.update({ id: work.id, notes: value || null }); reload() }} />
      <Section title="Histórico" id="work-history">{historyError ? <div className="section-error"><p>Não foi possível carregar o histórico.</p><Button onClick={() => void loadHistory()}>Tentar novamente</Button></div> : <HistoryList history={historyEntries.slice(0, historyLimit)} onUndo={async (historyId) => { try { await window.auri.progress.undo({ historyId }); showToast({ kind: 'info', message: 'Alteração desfeita.' }); reload() } catch (error) { showToast({ kind: 'error', message: mapDomainError(error) }) } }} />}{historyEntries.length > historyLimit && <Button onClick={() => setHistoryLimit((value) => value + 20)}>Mostrar mais</Button>}</Section>
    </div>

    {dialog === 'edit' && <WorkEditorDialog open details={details} onClose={() => setDialog(null)} onSaved={reload} />}
    {dialog === 'progress' && <ProgressDialog open work={work} sources={details.sources} onClose={() => setDialog(null)} onSaved={reload} />}
    {dialog === 'source' && <SourceDialog open workId={work.id} source={editingSource} onClose={() => { setDialog(null); setEditingSource(null) }} onSaved={reload} />}
    {dialog === 'cover' && <CoverDialog open work={work} onClose={() => setDialog(null)} onSaved={reload} />}
    {dialog === 'metadata' && <MetadataRefreshDialog open workId={work.id} onClose={() => setDialog(null)} onSaved={reload} />}
    <WorkMergeDialog open={mergeOpen} currentWork={work} onClose={() => setMergeOpen(false)} onMerged={(primaryWorkId) => { setMergeOpen(false); refreshData(); showToast({ kind: 'success', message: 'Obras mescladas.' }); if (primaryWorkId === id) { void loadDetails(); void loadHistory() } else navigate(`/work/${primaryWorkId}`) }} />
    {relation && <RelationDialog open kind={relation} work={work} onClose={() => setRelation(null)} onSaved={reload} />}
    {resume.dialog}
    <Dialog open={collectionsOpen} title="Gerenciar coleções" description="Marque as coleções às quais esta obra pertence." onClose={() => setCollectionsOpen(false)} footer={<><Button onClick={() => { setCollectionsOpen(false); setRelation('collection') }}>Criar coleção</Button><Button variant="primary" onClick={() => setCollectionsOpen(false)}>Concluir</Button></>}><div className="collection-checklist">{details.allCollections.map((collection) => { const checked = details.collections.some((item) => item.id === collection.id); return <label key={collection.id}><input type="checkbox" checked={checked} onChange={(event) => void updateCollection(collection.id, event.target.checked)} /><span>{collection.name}</span></label> })}{details.allCollections.length === 0 && <p className="inline-empty">Nenhuma coleção criada.</p>}</div></Dialog>
    <ConfirmDialog open={trashOpen} title="Mover para a Lixeira?" context={<strong>{work.title}</strong>} description="A obra poderá ser restaurada depois. Seu progresso, histórico, fontes e notas serão preservados." confirmLabel="Mover para a Lixeira" danger onClose={() => setTrashOpen(false)} onConfirm={async () => { try { await window.auri.works.trash({ workId: work.id }); refreshData(); showToast({ kind: 'success', message: `“${work.title}” foi movida para a Lixeira.` }); navigate('/library') } catch (error) { showToast({ kind: 'error', message: mapDomainError(error) }) } }} />
    <ConfirmDialog open={deleteSource !== null} title="Excluir esta fonte permanentemente?" description="Arquivar preserva o cadastro completo. Ao excluir, a fonte deixa de existir; o histórico mantém apenas nome e domínio." confirmLabel="Excluir" danger onClose={() => setDeleteSource(null)} onConfirm={async () => { if (!deleteSource) return; await sourceAction(() => window.auri.sources.deletePermanently({ sourceId: deleteSource.id }), 'Fonte excluída.', reload, showToast); setDeleteSource(null) }} />
  </div>
}

function WorkSkeleton() { return <div className="page work-page"><div className="work-skeleton"><div /><div><i /><i /><i /></div></div><div className="work-skeleton__surface" /><div className="work-skeleton__surface work-skeleton__surface--short" /></div> }
function Section({ id, title, action, onAction, featured = false, children }: { id?: string; title: string; action?: string; onAction?(): void; featured?: boolean; children: React.ReactNode }) { return <section id={id} tabIndex={id ? -1 : undefined} aria-labelledby={id ? `${id}-title` : undefined} className={`work-section ${featured ? 'work-section--featured' : ''}`}><div className="work-section__heading"><h2 id={id ? `${id}-title` : undefined}>{title}</h2>{action && <button onClick={onAction}>+ {action}</button>}</div>{children}</section> }
function EmptyInline({ text, action, onClick }: { text: string; action: string; onClick(): void }) { return <div className="inline-empty"><span>{text}</span><button onClick={onClick}>{action}</button></div> }
function ChipList({ items, onRemove, empty, personal = false }: { items: Array<{ id: string; label: string; hint?: string }>; onRemove(id: string): void; empty: string; personal?: boolean }) { if (!items.length) return <p className="inline-empty">{empty}</p>; return <div className={`detail-chips ${personal ? 'detail-chips--personal' : ''}`}>{items.map((item) => <span key={item.id}>{item.label}{item.hint && <small>{item.hint}</small>}<button aria-label={`Remover ${item.label}`} onClick={() => onRemove(item.id)}>×</button></span>)}</div> }
function groupCreators(details: WorkDetails): Array<[string, string]> { const groups = new Map<string, string[]>(); for (const creator of details.creators) groups.set(CREATOR_ROLES[creator.role] ?? creator.role, [...(groups.get(CREATOR_ROLES[creator.role] ?? creator.role) ?? []), creator.name]); return [...groups.entries()].map(([label, names]) => [label, names.join(', ')]) }

function NoteSection({ title, value, placeholder, featured = false, onSave }: { title: string; value: string; placeholder: string; featured?: boolean; onSave(value: string): Promise<void> }) { const [editing, setEditing] = useState(false); const [draft, setDraft] = useState(value); const [busy, setBusy] = useState(false); const { showToast } = useToast(); useEffect(() => setDraft(value), [value]); return <Section featured={featured} title={title} action={editing ? undefined : value ? 'Editar' : 'Adicionar'} onAction={() => setEditing(true)}>{editing ? <div className="note-editor"><textarea autoFocus rows={5} value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={placeholder} /><div><Button onClick={() => { setDraft(value); setEditing(false) }}>Cancelar</Button><Button variant="primary" disabled={busy} onClick={async () => { setBusy(true); try { await onSave(draft.trim()); setEditing(false); showToast({ kind: 'success', message: 'Nota salva.' }) } catch (error) { showToast({ kind: 'error', message: mapDomainError(error) }) } finally { setBusy(false) } }}>Salvar</Button></div></div> : value ? <p className="personal-note">“{value}”</p> : <p className="inline-empty">{placeholder}</p>}</Section> }

function HistoryList({ history, onUndo }: { history: ReadingHistory[]; onUndo(id: string): void }) { if (!history.length) return <p className="inline-empty">Nenhuma alteração de progresso registrada.</p>; return <ol className="history-list">{history.map((event, index) => <li key={event.id} className={`history-event history-event--${event.eventType}`}><time>{new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(event.occurredAt))}</time><div><strong>{historyText(event)}</strong>{(event.sourceNameSnapshot || event.sourceDomainSnapshot) && <span>{event.sourceNameSnapshot || event.sourceDomainSnapshot}</span>}{event.note && <p>“{event.note}”</p>}</div>{index === 0 && (event.eventType === 'progress_update' || event.eventType === 'correction') && <button onClick={() => onUndo(event.id)}>Desfazer alteração</button>}</li>)}</ol> }
function historyText(event: ReadingHistory): string { if (event.eventType === 'initial_progress') return `Progresso inicial definido como ${event.newChapter?.label}.`; if (event.eventType === 'undo') return `Alteração desfeita · ${event.oldChapter?.label ?? '—'} → ${event.newChapter?.label ?? '—'}`; return `${event.oldChapter?.label ?? '—'} → ${event.newChapter?.label ?? '—'}` }
async function removeRelation(operation: () => Promise<void>, reload: () => void, showToast: ReturnType<typeof useToast>['showToast']) { try { await operation(); reload(); showToast({ kind: 'info', message: 'Informação removida.' }) } catch (error) { showToast({ kind: 'error', message: mapDomainError(error) }) } }
async function sourceAction(operation: () => Promise<unknown>, message: string, reload: () => void, showToast: ReturnType<typeof useToast>['showToast']) { try { await operation(); reload(); showToast({ kind: 'success', message }) } catch (error) { showToast({ kind: 'error', message: mapDomainError(error) }) } }

/** Mostra para onde “Continuar lendo” leva nesta fonte, ou por que não há destino. */
function SeriesPageNote({ page }: { page?: SeriesPage }) {
  if (!page) return null
  if (page.state === 'unresolved') return <small className="source-row__series source-row__series--warning">Página da obra não identificada. O capítulo salvo não será aberto no lugar dela.</small>
  if (!page.url) return <small className="source-row__series source-row__series--warning">Página da obra ainda não confirmada. Corrija o endereço ou tente de novo mais tarde.</small>
  return <small className="source-row__series" title={page.url}>Página da obra: {seriesPath(page.url)}</small>
}

function seriesPath(url: string): string {
  const parsed = new URL(url)
  return `${parsed.hostname}${parsed.pathname}`
}
