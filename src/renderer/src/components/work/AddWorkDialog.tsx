import { useEffect, useRef, useState } from 'react'
import type { Collection, CoverResult, DesktopAddWorkDraft, DetailedCreateWorkRequest, MediaType, MetadataReview, MetadataSearchResult, UrlMetadataAnalysis, UserStatus, WorkCreationReview as CreationReview, WorkCreationReviewRequest } from '@shared/contracts'
import { navigate } from '../../app/navigation'
import { useDebouncedValue } from '../../hooks/use-debounced-value'
import { MEDIA_TYPE_LABELS, PUBLICATION_LABELS, STATUS_LABELS, mapDomainError } from '../../lib/format'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Icon, type IconName } from '../ui/Icon'
import { Select } from '../ui/Select'
import { useToast } from '../ui/Toast'
import { EMPTY_WORK_FORM, WorkForm, splitNames, type WorkFormState } from './WorkForm'
import { useShortcutScope } from '../../app/keyboard-shortcuts'
import { APP_BRAND } from '@shared/constants/app-branding'
import { blocksAddWorkNavigation, runExclusiveAddWorkPersistence } from '../../lib/add-work-persistence'
import { resolveSourceIdentity } from '@shared/utils/source-identity'
import { preferredHumanPageTitle } from '@shared/utils/normalize-work-title'
import { WorkCreationReview } from './WorkCreationReview'
import { refreshRejectedWorkCreation, reviewWorkCreation, type CreationReviewFailure } from '../../lib/work-creation-review'

type Mode = 'choose' | 'url' | 'urlPreview' | 'search' | 'review' | 'quick' | 'manual'
export type AddWorkChooserMode = Extract<Mode, 'url' | 'search' | 'quick' | 'manual'>
export type AddWorkChoice = { mode: AddWorkChooserMode; title: string; description: string; icon: IconName; recommended?: boolean }

export const ADD_WORK_CHOICES: readonly AddWorkChoice[] = [
  { mode: 'url', title: 'Adicionar por URL', description: 'Cole a página da obra e deixe o Auri identificar as informações.', icon: 'link', recommended: true },
  { mode: 'search', title: 'Buscar metadados', description: 'Pesquise no AniList e revise os dados antes de importar.', icon: 'search' },
  { mode: 'quick', title: 'Adicionar rapidamente', description: 'Informe apenas o essencial e continue depois.', icon: 'clock' },
  { mode: 'manual', title: 'Adicionar manualmente', description: 'Tenha controle sobre todos os dados da obra.', icon: 'edit' }
]
type SearchState = 'idle' | 'loading' | 'ready' | 'error'
type ImportForm = { title: string; mediaType: MediaType; userStatus: UserStatus; chapter: string; sourceName: string; sourceUrl: string; lastReadNote: string; allowProbable: boolean }
type CreationSession = { draft: WorkCreationReviewRequest; save(reviewedWorkIds?: string[]): Promise<void>; review: CreationReview; failure?: CreationReviewFailure }

type UrlDraft = { title: string; sourceName: string; sourceUrl: string; description: string; coverUrl: string }

const ADD_WORK_SEARCH_REQUEST = 'add-work:search'
const ADD_WORK_REVIEW_REQUEST = 'add-work:review'
const ADD_WORK_IMPORT_REQUEST = 'add-work:import'

export function isImportReviewDirty(current: ImportForm, initial: ImportForm | null): boolean {
  return initial !== null && JSON.stringify(current) !== JSON.stringify(initial)
}


export function isManualWorkValid(manual: Pick<WorkFormState, 'title'>): boolean {
  return Boolean(manual.title.trim())
}

export function createManualWorkRequest(manual: WorkFormState): DetailedCreateWorkRequest {
  return {
    title: manual.title,
    mediaType: manual.mediaType,
    userStatus: manual.userStatus,
    publicationStatus: manual.publicationStatus || null,
    description: manual.description.trim() || null,
    countryCode: manual.countryCode.trim() || null,
    startDate: manual.startDate.trim() || null,
    endDate: manual.endDate.trim() || null,
    chapter: manual.chapter.trim() || null,
    rating: manual.rating === '' ? null : Number(manual.rating),
    favorite: manual.favorite,
    notes: manual.notes.trim() || null,
    lastReadNote: manual.lastReadNote.trim() || null,
    cover: manual.coverMode === 'remote' && manual.coverUrl.trim() ? { type: 'remote', sourceUrl: manual.coverUrl.trim(), customPath: null } : undefined,
    aliases: manual.aliases.filter((item) => item.name.trim()).map((item) => ({ name: item.name, kind: item.kind, source: 'user' })),
    creators: manual.creators.filter((item) => item.name.trim()).map((item) => ({ ...item, source: 'user' })),
    genres: splitNames(manual.genres),
    tags: manual.tags,
    collectionIds: manual.collectionIds,
    source: manual.sourceUrl.trim() || manual.sourceLastUrl.trim() ? {
      name: manual.sourceName.trim() || null,
      language: manual.sourceLanguage,
      seriesUrl: manual.sourceUrl.trim() || null,
      lastReadUrl: manual.sourceLastUrl.trim() || null,
      translatorGroup: manual.sourceGroup.trim() || null,
      isPreferred: manual.sourcePreferred
    } : undefined
  }
}

export function createMetadataWorkRequest(review: MetadataReview, form: ImportForm): WorkCreationReviewRequest {
  const { metadata } = review
  return {
    title: form.title, mediaType: form.mediaType, userStatus: form.userStatus,
    chapter: form.chapter.trim() || null, lastReadNote: form.lastReadNote.trim() || null,
    publicationStatus: metadata.publicationStatus, description: metadata.description,
    countryCode: metadata.countryCode, startDate: metadata.startDate, endDate: metadata.endDate,
    aliases: metadata.aliases.map((alias) => ({ ...alias, source: metadata.provider })),
    externalRefs: [{ provider: metadata.provider, externalId: metadata.externalId, canonicalUrl: metadata.canonicalUrl }],
    creators: metadata.creators.map((creator) => ({ ...creator, source: metadata.provider })),
    genres: metadata.genres,
    cover: metadata.coverUrl ? { type: 'remote', sourceUrl: metadata.coverUrl } : undefined,
    discoveryTitles: [metadata.title],
    source: form.sourceUrl.trim() ? { name: form.sourceName.trim() || null, seriesUrl: form.sourceUrl.trim(), isPreferred: true } : undefined
  }
}

export function createExternalDraftForm(draft: DesktopAddWorkDraft): WorkFormState {
  const identity = resolveSourceIdentity({
    pageUrl: draft.pageUrl,
    canonicalUrl: draft.canonicalUrl,
    detectedChapter: draft.detectedChapter,
    title: draft.title,
    domain: new URL(draft.pageUrl).hostname
  })
  return {
    ...EMPTY_WORK_FORM,
    title: preferredHumanPageTitle({ title: draft.title, siteName: draft.sourceName, domain: new URL(draft.pageUrl).hostname }) ?? '',
    chapter: draft.detectedChapter?.value ?? '',
    sourceName: draft.sourceName ?? '',
    sourceUrl: identity?.seriesUrl ?? draft.canonicalUrl ?? draft.pageUrl,
    sourceLastUrl: identity && identity.pageUrl !== identity.seriesUrl ? identity.pageUrl : '',
    sourcePreferred: false,
    coverMode: draft.coverUrl ? 'remote' : 'none',
    coverUrl: draft.coverUrl ?? ''
  }
}

export function duplicateSourceNotice(error: unknown): { workId: string; workTitle: string } | null {
  if (!error || typeof error !== 'object' || !('error' in error)) return null
  const shape = (error as { error?: { code?: string; details?: Record<string, unknown> } }).error
  if (!['DUPLICATE_SOURCE', 'DUPLICATE_WORK', 'DUPLICATE_EXTERNAL_REF'].includes(shape?.code ?? '') || typeof shape?.details?.workId !== 'string') return null
  return {
    workId: shape.details.workId,
    workTitle: typeof shape.details.workTitle === 'string' ? shape.details.workTitle : 'Obra existente'
  }
}

function AddWorkChoiceContent({ choice, showArrow = false }: { choice: AddWorkChoice; showArrow?: boolean }) {
  return <>
    <span className="add-mode-card__icon"><Icon name={choice.icon} /></span>
    <span className="add-mode-card__copy">
      <span className="add-mode-card__title"><strong>{choice.title}</strong>{choice.recommended && <span className="add-mode-card__badge">Recomendado</span>}</span>
      <span>{choice.description}</span>
    </span>
    {showArrow && <Icon name="chevron-right" className="add-mode-card__arrow" />}
  </>
}

export function AddWorkChooser({ onSelect, onCancel }: { onSelect(mode: AddWorkChooserMode): void; onCancel(): void }) {
  const primary = ADD_WORK_CHOICES[0]
  const secondary = ADD_WORK_CHOICES.slice(1, 3)
  const manual = ADD_WORK_CHOICES[3]
  return <div className="add-mode-chooser">
    <button type="button" className="add-mode-card add-mode-card--primary" data-dialog-initial-focus data-add-work-mode={primary.mode} onClick={() => onSelect(primary.mode)}>
      <AddWorkChoiceContent choice={primary} showArrow />
    </button>
    <div className="add-mode-chooser__label">Outras formas</div>
    <div className="add-mode-chooser__secondary">
      {secondary.map((choice) => <button type="button" className="add-mode-card add-mode-card--secondary" data-add-work-mode={choice.mode} key={choice.mode} onClick={() => onSelect(choice.mode)}><AddWorkChoiceContent choice={choice} /></button>)}
    </div>
    <button type="button" className="add-mode-card add-mode-card--manual" data-add-work-mode={manual.mode} onClick={() => onSelect(manual.mode)}>
      <AddWorkChoiceContent choice={manual} showArrow />
    </button>
    <div className="add-mode-chooser__actions"><Button onClick={onCancel}>Cancelar</Button></div>
  </div>
}

export function AddWorkDialog({ open, draft, onClose, onCreated }: { open: boolean; draft?: DesktopAddWorkDraft | null; onClose(): void; onCreated(): void }) {
  const [mode, setMode] = useState<Mode>('choose')
  const [creationReview, setCreationReview] = useState<CreationSession | null>(null)
  const [quick, setQuick] = useState({ title: '', chapter: '', status: 'reading' as UserStatus })
  const [manual, setManual] = useState<WorkFormState>(EMPTY_WORK_FORM)
  const [collections, setCollections] = useState<Collection[]>([])
  const [busy, setBusy] = useState(false)
  const [isPersisting, setIsPersisting] = useState(false)
  const [confirmClose, setConfirmClose] = useState(false)
  const [query, setQuery] = useState('')
  const debouncedQuery = useDebouncedValue(query, 420)
  const [searchState, setSearchState] = useState<SearchState>('idle')
  const [results, setResults] = useState<MetadataSearchResult[]>([])
  const [searchError, setSearchError] = useState('')
  const [review, setReview] = useState<MetadataReview | null>(null)
  const [importForm, setImportForm] = useState<ImportForm>({ title: '', mediaType: 'other', userStatus: 'want_to_read', chapter: '', sourceName: '', sourceUrl: '', lastReadNote: '', allowProbable: false })
  const [initialImportForm, setInitialImportForm] = useState<ImportForm | null>(null)
  const [urlInput, setUrlInput] = useState('')
  const [urlError, setUrlError] = useState('')
  const [urlAnalysis, setUrlAnalysis] = useState<UrlMetadataAnalysis | null>(null)
  const [urlDraft, setUrlDraft] = useState<UrlDraft | null>(null)
  const requestId = useRef(0)
  const metadataFlowId = useRef(0)
  const urlRequestId = useRef(0)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const { showToast } = useToast()
  const consumedDraft = useRef<DesktopAddWorkDraft | null>(null)
  const persistenceLock = useRef(false)

  useEffect(() => { if (open) void window.auri.collections.list().then(setCollections).catch(() => setCollections([])) }, [open])
  useEffect(() => {
    if (!open || !draft || consumedDraft.current === draft) return
    consumedDraft.current = draft
    setManual(createExternalDraftForm(draft))
    setMode('manual')
  }, [draft, open])
  useEffect(() => {
    if (!open || mode !== 'search') return
    const trimmed = debouncedQuery.trim()
    if (trimmed.length < 3) { setSearchState('idle'); setResults([]); return }
    const id = ++requestId.current
    setSearchState('loading'); setSearchError('')
    void window.auri.metadata.search({ provider: 'anilist', query: trimmed, requestId: ADD_WORK_SEARCH_REQUEST }).then((items) => {
      if (id !== requestId.current) return
      setResults(items); setSearchState('ready')
    }).catch((error) => {
      if (id !== requestId.current) return
      const code = errorCode(error)
      setSearchError(code === 'METADATA_RATE_LIMITED'
        ? 'O AniList limitou as consultas. Aguarde um pouco e tente novamente.'
        : code === 'METADATA_TIMEOUT'
          ? 'Não foi possível obter uma resposta do AniList a tempo. Tente novamente.'
          : 'A busca online não está disponível agora. Você ainda pode adicionar a obra manualmente.')
      setSearchState('error')
    })
    return () => {
      requestId.current += 1
      void window.auri.metadata.cancel({ requestId: ADD_WORK_SEARCH_REQUEST })
    }
  }, [debouncedQuery, mode, open])

  const quickDirty = mode === 'quick' && (Boolean(quick.title.trim()) || Boolean(quick.chapter.trim()) || quick.status !== 'reading')
  const reviewDirty = mode === 'review' && isImportReviewDirty(importForm, initialImportForm)
  const dirty = quickDirty || (mode === 'manual' && JSON.stringify(manual) !== JSON.stringify(EMPTY_WORK_FORM)) ||
    ((mode === 'url' || mode === 'urlPreview') && Boolean(urlInput.trim())) || reviewDirty
  useEffect(() => { void window.auri.updates.setDirty({ scope: 'add-work', dirty: open && dirty }) }, [dirty, open])
  useEffect(() => () => { void window.auri.updates.setDirty({ scope: 'add-work', dirty: false }) }, [])
  const invalidatePending = () => {
    requestId.current += 1
    metadataFlowId.current += 1
    urlRequestId.current += 1
    for (const pendingId of [ADD_WORK_SEARCH_REQUEST, ADD_WORK_REVIEW_REQUEST, ADD_WORK_IMPORT_REQUEST]) {
      void window.auri.metadata.cancel({ requestId: pendingId })
    }
  }
  const reset = () => { invalidatePending(); setCreationReview(null); setBusy(false); setIsPersisting(false); setMode('choose'); setQuick({ title: '', chapter: '', status: 'reading' }); setManual(EMPTY_WORK_FORM); setQuery(''); setResults([]); setReview(null); setInitialImportForm(null); setUrlInput(''); setUrlError(''); setUrlAnalysis(null); setUrlDraft(null); setConfirmClose(false) }
  const close = () => { reset(); onClose() }
  const interactionBlocked = blocksAddWorkNavigation(isPersisting)
  const requestClose = () => { if (persistenceLock.current) return; if (creationReview) { setCreationReview(null); return }; if (dirty) setConfirmClose(true); else close() }
  const changeStep = (action: () => void) => { if (!persistenceLock.current) action() }
  const persist = <T,>(operation: () => Promise<T>) => runExclusiveAddWorkPersistence(
    persistenceLock,
    (pending) => { setIsPersisting(pending); setBusy(pending) },
    operation
  )

  async function attemptCreation(draft: WorkCreationReviewRequest, save: CreationSession['save'], reviewedWorkIds?: string[], forceReview = false) {
    if (creationReview?.failure?.refreshFailed) return
    await persist(async () => {
      try {
        const result = await reviewWorkCreation({ draft, preview: (input) => window.auri.works.previewCreate(input), save, reviewedWorkIds, forceReview })
        if (result.kind === 'review') setCreationReview({ draft, save, review: result.review, failure: result.failure })
      } catch (error) {
        if (!creationReview) throw error
        setCreationReview({ ...creationReview, failure: { error: creationReview.failure?.error ?? error, refreshFailed: true } })
      }
    })
  }

  async function retryCreationReview() {
    if (!creationReview) return
    await persist(async () => {
      try {
        const review = await window.auri.works.previewCreate(creationReview.draft)
        setCreationReview({ ...creationReview, review, failure: creationReview.failure && { ...creationReview.failure, refreshFailed: false } })
      } catch (error) {
        setCreationReview({ ...creationReview, failure: { error: creationReview.failure?.error ?? error, refreshFailed: true } })
      }
    })
  }

  async function addReviewedSource(workId: string) {
    if (!creationReview || creationReview.failure?.refreshFailed) return
    await persist(async () => {
      try {
        const source = await window.auri.works.addReviewedSource({ workId, draft: creationReview.draft })
        onCreated(); close()
        showToast({ kind: 'success', message: `${source.domain} foi adicionada como fonte.`, action: { label: 'Abrir obra', onClick: () => navigate(`/work/${workId}`) } })
      } catch (error) {
        const result = await refreshRejectedWorkCreation(creationReview.draft, (input) => window.auri.works.previewCreate(input), error, creationReview.review)
        setCreationReview({ ...creationReview, review: result.review, failure: result.failure })
      }
    })
  }

  async function analyzeUrl() {
    if (!urlInput.trim()) return
    const id = ++urlRequestId.current
    setBusy(true); setUrlError('')
    try {
      const analysis = await window.auri.urlMetadata.analyze({ url: urlInput.trim() })
      if (id !== urlRequestId.current) return
      setUrlAnalysis(analysis)
      setUrlDraft({
        title: analysis.metadata.title ?? '',
        sourceName: analysis.metadata.siteName ?? analysis.metadata.domain,
        sourceUrl: analysis.metadata.finalUrl,
        description: analysis.metadata.description ?? '',
        coverUrl: analysis.metadata.coverUrl ?? ''
      })
      setMode('urlPreview')
    } catch (error) {
      if (id === urlRequestId.current) setUrlError(mapDomainError(error))
    } finally { if (id === urlRequestId.current) setBusy(false) }
  }

  async function continueUrlManually() {
    if (!urlDraft) return
    setBusy(true)
    try {
      setManual({
        ...EMPTY_WORK_FORM,
        title: urlDraft.title,
        description: urlDraft.description,
        sourceName: urlDraft.sourceName,
        sourceUrl: urlDraft.sourceUrl,
        sourcePreferred: true,
        coverMode: urlDraft.coverUrl ? 'remote' : 'none',
        coverUrl: urlDraft.coverUrl
      })
      setMode('manual')
    } catch (error) { showToast({ kind: 'error', message: mapDomainError(error) }) } finally { setBusy(false) }
  }

  async function searchUrlOnAniList() {
    if (!urlDraft?.title.trim()) return
    setBusy(true)
    try {
      setQuery(urlDraft.title)
      setResults([]); setSearchState('idle')
      setMode('search')
    } catch (error) { showToast({ kind: 'error', message: mapDomainError(error) }) } finally { setBusy(false) }
  }

  async function selectResult(result: MetadataSearchResult) {
    const id = ++metadataFlowId.current
    setBusy(true)
    try {
      const next = await window.auri.metadata.review({ provider: result.provider, externalId: result.externalId, requestId: ADD_WORK_REVIEW_REQUEST })
      if (id !== metadataFlowId.current) return
      setReview(next)
      const nextForm: ImportForm = { title: next.metadata.title, mediaType: next.metadata.mediaType ?? 'other', userStatus: 'want_to_read', chapter: '', sourceName: urlDraft?.sourceName ?? '', sourceUrl: urlDraft?.sourceUrl ?? '', lastReadNote: '', allowProbable: false }
      setImportForm(nextForm)
      setInitialImportForm(nextForm)
      setMode('review')
    } catch (error) { if (id === metadataFlowId.current) showToast({ kind: 'error', message: mapDomainError(error) }) } finally { if (id === metadataFlowId.current) setBusy(false) }
  }

  async function importMetadata(forceReview = false) {
    if (!review) return
    const draft = createMetadataWorkRequest(review, importForm)
    try {
      await attemptCreation(draft, async (reviewedWorkIds) => {
        const details = await window.auri.metadata.import({
          provider: review.metadata.provider, externalId: review.metadata.externalId,
          title: importForm.title, mediaType: importForm.mediaType, userStatus: importForm.userStatus,
          chapter: draft.chapter, lastReadNote: draft.lastReadNote, source: draft.source,
          allowProbableDuplicate: reviewedWorkIds !== undefined, reviewedWorkIds, requestId: ADD_WORK_IMPORT_REQUEST
        })
        onCreated(); close()
        showToast({ kind: 'success', message: `✓ ${details.work.title} foi importada.`, action: { label: 'Abrir obra', onClick: () => navigate(`/work/${details.work.id}`) } })
      }, undefined, forceReview)
    } catch (error) { showToast({ kind: 'error', message: mapDomainError(error) }) }
  }

  async function submitQuick(forceReview = false) {
    if (!quick.title.trim()) return
    const draft: WorkCreationReviewRequest = { title: quick.title, mediaType: 'manhwa', userStatus: quick.status, ...(quick.chapter.trim() ? { chapter: quick.chapter } : {}) }
    try {
      await attemptCreation(draft, async (reviewedWorkIds) => {
        const work = await window.auri.works.create({ ...draft, reviewedWorkIds })
        onCreated(); close()
        showToast({ kind: 'success', message: `✓ ${work.title} foi adicionada à biblioteca.`, action: { label: 'Abrir obra', onClick: () => navigate(`/work/${work.id}`) } })
      }, undefined, forceReview)
    } catch (error) { showToast({ kind: 'error', message: mapDomainError(error) }) }
  }

  async function submitManual(forceReview = false) {
    if (!isManualWorkValid(manual)) return
    const draft = createManualWorkRequest(manual)
    try {
      await attemptCreation(draft, async (reviewedWorkIds) => {
        const details = await window.auri.works.createDetailed({ ...draft, reviewedWorkIds })
        if (manual.coverMode === 'custom') try { await window.auri.assets.selectCover({ workId: details.work.id }) } catch (error) { showToast({ kind: 'warning', message: `A obra foi criada, mas a capa não foi importada: ${mapDomainError(error)}` }) }
        onCreated(); close()
        showToast({ kind: 'success', message: `✓ ${details.work.title} foi adicionada à biblioteca.`, action: { label: 'Abrir obra', onClick: () => navigate(`/work/${details.work.id}`) } })
      }, undefined, forceReview)
    } catch (error) { showToast({ kind: 'error', message: mapDomainError(error) }) }
  }

  async function restoreDuplicateWork(workId: string) {
    try {
      await persist(async () => {
        await window.auri.works.restore({ workId })
        onCreated(); close()
        showToast({ kind: 'success', message: 'Obra restaurada.' })
        navigate(`/work/${workId}`)
      })
    } catch (error) { showToast({ kind: 'error', message: mapDomainError(error) }) }
  }

  const save = creationReview ? undefined : mode === 'quick' ? submitQuick : mode === 'manual' ? submitManual : mode === 'review' ? importMetadata : undefined
  const saveTitle = mode === 'quick' ? quick.title : mode === 'review' ? importForm.title : manual.title
  const reviewCanImport = mode !== 'review' || review?.duplicate?.kind !== 'trash'
  useShortcutScope({ save: save ? () => void save() : undefined, canSave: open && dirty && !busy && !confirmClose && Boolean(saveTitle.trim()) && reviewCanImport })

  const noResults = mode === 'search' && searchState === 'ready' && results.length === 0
  const retryTitle = () => { setQuery(''); setResults([]); setSearchState('idle'); window.setTimeout(() => searchInputRef.current?.focus(), 0) }
  const footer = creationReview ? <Button disabled={interactionBlocked} onClick={() => changeStep(() => setCreationReview(null))}>Voltar aos dados</Button>
    : mode === 'choose' ? undefined
    : mode === 'url' ? <><Button disabled={interactionBlocked} onClick={() => changeStep(() => { urlRequestId.current += 1; setBusy(false); setMode('choose') })}>Voltar</Button><Button variant="primary" disabled={busy || !urlInput.trim()} onClick={() => void analyzeUrl()}>{busy ? 'Analisando…' : 'Analisar URL'}</Button></>
      : mode === 'urlPreview' ? <Button disabled={interactionBlocked} onClick={() => changeStep(() => { urlRequestId.current += 1; setBusy(false); setMode('url') })}>Voltar</Button>
        : mode === 'search' ? <><Button disabled={interactionBlocked} onClick={() => changeStep(() => setMode(urlDraft ? 'urlPreview' : 'choose'))}>Voltar</Button>{!noResults && <Button disabled={interactionBlocked} onClick={() => changeStep(() => { if (urlDraft) void continueUrlManually(); else setMode('manual') })}>Adicionar manualmente</Button>}</>
          : mode === 'review' ? <><Button disabled={interactionBlocked} onClick={() => changeStep(() => setMode('search'))}>Voltar</Button>{review?.duplicate?.kind !== 'trash' ? <Button variant="primary" disabled={busy || !importForm.title.trim()} onClick={() => void importMetadata()}>{isPersisting ? 'Importando…' : `Importar para o ${APP_BRAND.name}`}</Button> : null}</>
            : <><Button disabled={interactionBlocked} onClick={() => changeStep(() => setMode(mode === 'manual' && urlDraft ? 'urlPreview' : 'choose'))}>Voltar</Button><Button variant="primary" disabled={busy || (mode === 'quick' ? !quick.title.trim() : !isManualWorkValid(manual))} onClick={() => void (mode === 'quick' ? submitQuick() : submitManual())}>{isPersisting ? 'Adicionando…' : mode === 'quick' ? 'Adicionar' : 'Adicionar obra'}</Button></>

  return <>
    <Dialog open={open} title={creationReview ? 'Conferir obra existente' : mode === 'url' || mode === 'urlPreview' ? 'Adicionar por URL' : mode === 'search' ? 'Buscar metadados' : mode === 'review' ? 'Revisar antes de importar' : mode === 'manual' ? 'Adicionar obra manualmente' : `Adicionar ao ${APP_BRAND.name}`} description={mode === 'choose' ? 'Escolha como deseja adicionar uma obra.' : undefined} busy={interactionBlocked} onClose={requestClose} footer={footer}>
      <fieldset className="add-work-fields" disabled={interactionBlocked}>
      {creationReview ? <WorkCreationReview draft={creationReview.draft} review={creationReview.review} busy={interactionBlocked} failure={creationReview.failure} onRetry={() => void retryCreationReview()}
        onOpen={(workId) => { if (persistenceLock.current) return; close(); navigate(`/work/${workId}`) }}
        onAddSource={(workId) => void addReviewedSource(workId)}
        onKeepSeparate={(ids) => void attemptCreation(creationReview.draft, creationReview.save, ids).catch((error) => showToast({ kind: 'error', message: mapDomainError(error) }))} /> : <>
      {mode === 'choose' && <AddWorkChooser onSelect={setMode} onCancel={close} />}
      {mode === 'url' && <form className="url-analyze-form" onSubmit={(event) => { event.preventDefault(); void analyzeUrl() }}><label className="field"><span>URL da página da obra</span><input type="url" autoFocus value={urlInput} onChange={(event) => { urlRequestId.current += 1; setBusy(false); setUrlInput(event.target.value); setUrlError('') }} placeholder="https://…" /></label><p className="metadata-hint">O {APP_BRAND.name} acessa somente páginas públicas HTTP/HTTPS e não adiciona nada sem sua confirmação.</p>{urlError && <div className="metadata-error" role="alert"><p>{urlError}</p><Button onClick={() => void analyzeUrl()}>Tentar novamente</Button></div>}</form>}
      {mode === 'urlPreview' && urlAnalysis && urlDraft && <UrlMetadataPreview analysis={urlAnalysis} draft={urlDraft} setDraft={(next) => { setUrlDraft(next); if (urlAnalysis.duplicate?.kind === 'work') setUrlAnalysis({ ...urlAnalysis, duplicate: null }) }} busy={busy} persisting={interactionBlocked} onAniList={() => void searchUrlOnAniList()} onManual={() => void continueUrlManually()} onOpen={(workId) => { if (persistenceLock.current) return; close(); navigate(`/work/${workId}`) }} onCancel={requestClose} />}
      {mode === 'search' && <div className="metadata-search"><label className="field"><span>Título da obra</span><input ref={searchInputRef} autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Digite pelo menos 3 caracteres" /></label><p className="metadata-search-tip"><strong>Não encontrou?</strong> O AniList pode não reconhecer o título em português usado pelo site onde você lê. Tente pesquisar pelo título em inglês, romanizado ou no idioma original.</p>{searchState === 'idle' && <p className="metadata-hint">Os resultados aparecem após uma pequena pausa na digitação.</p>}{searchState === 'loading' && <div className="metadata-skeleton" role="status"><i /><i /><i /></div>}{searchState === 'error' && <div className="metadata-error" role="alert"><p>{searchError}</p><Button onClick={() => { setSearchState('idle'); setQuery(`${query} `) }}>Tentar novamente</Button></div>}{noResults && <NoMetadataResults onRetry={retryTitle} onManual={() => urlDraft ? void continueUrlManually() : setMode('manual')} />}{searchState === 'ready' && results.length > 0 && <div className="metadata-results">{results.map((result) => <button key={`${result.provider}:${result.externalId}`} disabled={busy} onClick={() => void selectResult(result)}><span className="metadata-result__cover">{result.title.charAt(0)}</span><span><strong>{result.title}</strong><small>{[result.originalTitle, result.startDate?.slice(0, 4), result.mediaType ? MEDIA_TYPE_LABELS[result.mediaType] : null].filter(Boolean).join(' · ')}</small></span><b aria-hidden="true">›</b></button>)}</div>}</div>}
      {mode === 'review' && review && <MetadataReviewForm review={review} form={importForm} setForm={setImportForm} persisting={interactionBlocked} onOpen={(workId) => { if (persistenceLock.current) return; close(); navigate(`/work/${workId}`) }} onRestore={restoreDuplicateWork} />}
      {mode === 'quick' && <form className="quick-work-form" onSubmit={(event) => { event.preventDefault(); void submitQuick() }}><label className="field"><span>Título *</span><input autoFocus value={quick.title} onChange={(event) => setQuick({ ...quick, title: event.target.value })} placeholder="Ex.: Nano Machine" /></label><label className="field"><span>Último capítulo concluído</span><input value={quick.chapter} onChange={(event) => setQuick({ ...quick, chapter: event.target.value })} placeholder="183, 10A ou Prólogo" /></label><label className="field"><span>Status</span><Select label="Status pessoal" value={quick.status} onChange={(status) => setQuick({ ...quick, status: status as UserStatus })} options={Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label }))} /></label></form>}
      {mode === 'manual' && <WorkForm value={manual} onChange={setManual} collections={collections} progressive />}
      {['quick', 'manual', 'review'].includes(mode) && <Button disabled={busy || !saveTitle.trim()} onClick={() => void (mode === 'quick' ? submitQuick(true) : mode === 'manual' ? submitManual(true) : importMetadata(true))}>Pesquisar na biblioteca</Button>}
      </>}
      </fieldset>
    </Dialog>
    <Dialog open={confirmClose} title="Você possui alterações não salvas." description={mode === 'manual' || mode === 'review' ? 'Salve agora ou descarte o que foi preenchido.' : 'A análise atual será descartada.'} busy={interactionBlocked} onClose={() => { if (!persistenceLock.current) setConfirmClose(false) }} footer={<><Button variant="danger" disabled={interactionBlocked} onClick={() => { if (!persistenceLock.current) close() }}>Descartar</Button><Button disabled={interactionBlocked} onClick={() => { if (!persistenceLock.current) setConfirmClose(false) }}>Continuar editando</Button>{mode === 'manual' && <Button variant="primary" disabled={busy || !isManualWorkValid(manual)} onClick={() => { setConfirmClose(false); void submitManual() }}>{isPersisting ? 'Salvando…' : 'Salvar'}</Button>}{mode === 'review' && <Button variant="primary" disabled={busy || !importForm.title.trim() || !reviewCanImport} onClick={() => { setConfirmClose(false); void importMetadata() }}>{isPersisting ? 'Importando…' : 'Importar'}</Button>}</>} />
  </>
}

export function NoMetadataResults({ onRetry, onManual }: { onRetry(): void; onManual(): void }) {
  return <section className="metadata-empty" aria-live="polite"><h3>Nenhum resultado encontrado.</h3><p>O AniList pode ter esta obra cadastrada com outro título.</p><p>Tente pesquisar pelo:</p><ul><li>título em inglês;</li><li>título romanizado;</li><li>título original.</li></ul><p>Você normalmente encontra um desses nomes na página da obra ou pesquisando o título na web.</p><div><Button onClick={onRetry}>Tentar outro título</Button><Button variant="primary" onClick={onManual}>Adicionar manualmente</Button></div></section>
}

function UrlMetadataPreview({ analysis, draft, setDraft, busy, persisting, onAniList, onManual, onOpen, onCancel }: {
  analysis: UrlMetadataAnalysis
  draft: UrlDraft
  setDraft(value: UrlDraft): void
  busy: boolean
  persisting: boolean
  onAniList(): void
  onManual(): void
  onOpen(workId: string): void
  onCancel(): void
}) {
  const { metadata } = analysis
  const partial = !metadata.title && !metadata.description && !metadata.coverUrl
  const debouncedCoverUrl = useDebouncedValue(draft.coverUrl, 420)
  const [coverPreview, setCoverPreview] = useState<CoverResult>({ state: 'placeholder', dataUrl: null, source: 'none', cached: false })
  useEffect(() => {
    let active = true
    if (!debouncedCoverUrl.trim()) { setCoverPreview({ state: 'placeholder', dataUrl: null, source: 'none', cached: false }); return () => { active = false } }
    setCoverPreview({ state: 'placeholder', dataUrl: null, source: 'remote', cached: false })
    void window.auri.covers.preview({ url: debouncedCoverUrl }).then((result) => { if (active) setCoverPreview(result) }).catch(() => { if (active) setCoverPreview({ state: 'error', dataUrl: null, source: 'remote', cached: false }) })
    return () => { active = false }
  }, [debouncedCoverUrl])
  return <div className="url-metadata-preview">
    <div className="url-preview-summary">
      <div className="metadata-summary__cover" aria-busy={Boolean(draft.coverUrl) && coverPreview.state === 'placeholder'}>{coverPreview.dataUrl ? <img src={coverPreview.dataUrl} alt="" /> : draft.title.trim().charAt(0).toLocaleUpperCase('pt-BR') || 'L'}</div>
      <div><span className="page-kicker">{metadata.siteName ?? metadata.domain}</span><h3>{draft.title || 'Título não identificado'}</h3><p>{!draft.coverUrl ? 'Nenhuma capa detectada.' : coverPreview.state === 'ready' ? `Preview processado pelo sistema de capas do ${APP_BRAND.name}.` : coverPreview.state === 'error' ? 'A capa foi detectada, mas o preview não pôde ser carregado.' : 'Preparando preview da capa…'}</p></div>
    </div>
    {partial && <div className="url-partial-callout"><strong>Não foi possível identificar automaticamente esta obra.</strong><p>Você pode completar os dados manualmente; a fonte já ficará preenchida.</p></div>}
    <div className="form-grid">
      <label className="field field--wide"><span>Título detectado</span><input value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} placeholder="Complete manualmente se necessário" /></label>
      <label className="field"><span>Nome do site</span><input value={draft.sourceName} onChange={(event) => setDraft({ ...draft, sourceName: event.target.value })} /></label>
      <label className="field"><span>Domínio</span><input value={metadata.domain} readOnly /></label>
      <label className="field field--wide"><span>URL final</span><input value={draft.sourceUrl} readOnly /></label>
      <label className="field field--wide"><span>Descrição detectada</span><textarea rows={3} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} placeholder="Nenhuma descrição detectada" /></label>
      <label className="field field--wide"><span>URL da capa</span><input type="url" value={draft.coverUrl} onChange={(event) => setDraft({ ...draft, coverUrl: event.target.value })} placeholder="Nenhuma capa detectada" /></label>
    </div>
    <dl className="metadata-facts"><div><dt>Canonical</dt><dd>{metadata.canonicalUrl ?? 'Não informado'}</dd></div><div><dt>URL analisada</dt><dd>{metadata.requestedUrl}</dd></div></dl>
    {<div className="url-preview-actions"><Button variant="primary" disabled={busy || draft.title.trim().length < 3} onClick={onAniList}>Pesquisar no AniList</Button><Button disabled={busy} onClick={onManual}>Continuar com dados detectados</Button></div>}
  </div>
}

function MetadataReviewForm({ review, form, setForm, persisting, onOpen, onRestore }: { review: MetadataReview; form: ImportForm; setForm(value: ImportForm): void; persisting: boolean; onOpen(workId: string): void; onRestore(workId: string): Promise<void> }) {
  const { metadata, duplicate } = review
  return <div className="metadata-review">
    {duplicate?.kind === 'trash' && <div className="duplicate-callout"><strong>Esta obra está na Lixeira.</strong><p>{duplicate.work.title}</p><Button disabled={persisting} onClick={() => onOpen(duplicate.work.id)}>Abrir existente</Button><Button disabled={persisting} onClick={() => void onRestore(duplicate.work.id)}>Restaurar</Button></div>}
    <div className="metadata-summary"><div className="metadata-summary__cover">{metadata.title.charAt(0)}</div><div><span className="page-kicker">AniList</span><h3>{metadata.title}</h3><p>{[metadata.originalTitle, metadata.startDate?.slice(0, 4), metadata.publicationStatus ? PUBLICATION_LABELS[metadata.publicationStatus] : null].filter(Boolean).join(' · ')}</p></div></div>
    {metadata.description && <p className="metadata-description">{metadata.description}</p>}
    <div className="form-grid"><label className="field field--wide"><span>Título no {APP_BRAND.name}</span><input value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></label><label className="field"><span>Tipo</span><Select label="Tipo da obra" value={form.mediaType} onChange={(mediaType) => setForm({ ...form, mediaType: mediaType as MediaType })} options={Object.entries(MEDIA_TYPE_LABELS).map(([value, label]) => ({ value, label }))} /></label><label className="field"><span>Meu status</span><Select label="Status pessoal" value={form.userStatus} onChange={(userStatus) => setForm({ ...form, userStatus: userStatus as UserStatus })} options={Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label }))} /></label><label className="field"><span>Último capítulo</span><input value={form.chapter} onChange={(event) => setForm({ ...form, chapter: event.target.value })} placeholder="Opcional" /></label><label className="field"><span>Nome da fonte <small>opcional</small></span><input value={form.sourceName} onChange={(event) => setForm({ ...form, sourceName: event.target.value })} /></label><label className="field field--wide"><span>Onde ler <small>opcional</small></span><input type="url" value={form.sourceUrl} onChange={(event) => setForm({ ...form, sourceUrl: event.target.value })} placeholder="https://…" /></label><label className="field field--wide"><span>Onde parei <small>opcional</small></span><textarea rows={2} value={form.lastReadNote} onChange={(event) => setForm({ ...form, lastReadNote: event.target.value })} /></label></div>
    <dl className="metadata-facts"><div><dt>Creators</dt><dd>{metadata.creators.map((item) => item.name).join(', ') || 'Não informado'}</dd></div><div><dt>Gêneros</dt><dd>{metadata.genres.join(', ') || 'Não informado'}</dd></div><div><dt>Títulos alternativos</dt><dd>{metadata.aliases.map((item) => item.name).join(', ') || 'Nenhum'}</dd></div></dl>
  </div>
}

function errorCode(error: unknown): string | undefined { return typeof error === 'object' && error !== null && 'error' in error ? (error as { error?: { code?: string } }).error?.code : undefined }
