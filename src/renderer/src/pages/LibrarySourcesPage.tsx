import { useCallback, useDeferredValue, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { LibrarySourceEntry, Source } from '@shared/contracts'
import { readingSourceUrl } from '@shared/reading-sources'
import { fetchSeriesPage } from '../lib/source-selection'
import { requestSourceFix } from '../app/source-fix'
import { useAppContext } from '../app/app-context'
import { subscribeToDataChanges } from '../app/data-changes'
import { useShortcutScope } from '../app/keyboard-shortcuts'
import { navigateToWork } from '../app/navigation'
import { acknowledgeLibraryNavigationContext, clearActiveLibraryNavigationSnapshot, peekLibraryNavigationContext, setActiveLibraryNavigationSnapshot } from '../app/navigation-session'
import { LibraryViews } from '../components/library/LibraryViews'
import { Button, IconButton } from '../components/ui/Button'
import { Dialog } from '../components/ui/Dialog'
import { Icon } from '../components/ui/Icon'
import { KeyboardMenu } from '../components/ui/KeyboardMenu'
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States'
import { useToast } from '../components/ui/Toast'
import { SourceDialog } from '../components/work/SourceDialog'
import { mapDomainError } from '../lib/format'
import { groupLibrarySources, indexLibrarySources, type IndexedLibrarySource, type LibrarySourceGroup } from '../lib/library-sources'

const PATH = '/library/sources'
const PAGE_SIZE = 50
const DATE_FORMAT = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' })
const SOURCE_STATUS = { active: 'Ativa', unavailable: 'Indisponível', archived: 'Arquivada' }

export function LibrarySourcesPage() {
  const { refreshData } = useAppContext()
  const { showToast } = useToast()
  const [restored] = useState(() => peekLibraryNavigationContext(PATH))
  const [search, setSearch] = useState(restored?.search ?? '')
  const deferredSearch = useDeferredValue(search)
  const [domain, setDomain] = useState<string | null | undefined>(restored?.sourceDomain)
  const [domainLimit, setDomainLimit] = useState(restored?.sourceList?.domainsShown ?? PAGE_SIZE)
  const [sourceLimit, setSourceLimit] = useState(restored?.sourceList?.sourcesShown ?? PAGE_SIZE)
  const [entries, setEntries] = useState<LibrarySourceEntry[] | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [details, setDetails] = useState<IndexedLibrarySource | null>(null)
  const [editing, setEditing] = useState<Source | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const revision = useRef(0)
  const pendingScroll = useRef(restored?.scrollTop)
  const pendingFocus = useRef<string | undefined>(restored?.sourceList?.focusId)

  const load = useCallback(async () => {
    const current = ++revision.current
    try {
      const result = await window.auri.sources.listLibrary()
      if (current !== revision.current) return
      setEntries(result)
      setLoadError(false)
    } catch {
      if (current === revision.current) setLoadError(true)
    }
  }, [])
  useEffect(() => {
    void load()
    const unsubscribe = subscribeToDataChanges(() => void load())
    return () => { revision.current += 1; unsubscribe() }
  }, [load])
  useEffect(() => {
    if (restored) acknowledgeLibraryNavigationContext(restored.id)
  }, [restored])
  useShortcutScope({ focusSearch: () => searchRef.current?.focus() })

  const index = useMemo(() => indexLibrarySources(entries ?? []), [entries])
  const groups = useMemo(() => groupLibrarySources(index, deferredSearch), [deferredSearch, index])
  const restoredDomainIndex = groups.findIndex((group) => group.domain === domain)
  const visibleDomains = Math.max(domainLimit, restoredDomainIndex + 1)
  useLayoutEffect(() => {
    if (!entries || pendingScroll.current === undefined || !contentRef.current) return
    contentRef.current.scrollTop = pendingScroll.current
    pendingScroll.current = undefined
    if (pendingFocus.current) {
      const id = CSS.escape(pendingFocus.current)
      contentRef.current.querySelector<HTMLButtonElement>(`[data-source-id="${id}"] button[aria-haspopup="menu"]`)?.focus({ preventScroll: true })
      pendingFocus.current = undefined
    }
  }, [entries, loadError])

  const snapshot = useCallback((focusId?: string) => ({
    path: PATH, search, sourceDomain: domain, query: {}, scrollTop: contentRef.current?.scrollTop ?? 0,
    sourceList: { domainsShown: visibleDomains, sourcesShown: sourceLimit, focusId }
  }), [domain, search, sourceLimit, visibleDomains])
  const recordSnapshot = () => setActiveLibraryNavigationSnapshot(snapshot())
  useEffect(() => {
    setActiveLibraryNavigationSnapshot(snapshot())
    return clearActiveLibraryNavigationSnapshot
  }, [snapshot])

  const openWork = (entry: IndexedLibrarySource) => navigateToWork(entry.source.workId, 'library', snapshot(entry.source.id))
  // Mesma regra de “Continuar lendo”: a página da obra nesta fonte, nunca o último capítulo.
  const openUrl = async (source: Source) => {
    try {
      const page = await fetchSeriesPage(source)
      if (!page?.url) {
        showToast({ kind: 'error', message: 'Não identificamos a página da obra nesta fonte.', action: { label: 'Corrigir endereço', onClick: () => requestSourceFix(source.workId, source.id) } })
        return
      }
      await window.auri.shell.openExternal({ url: page.url })
    } catch (error) { showToast({ kind: 'error', message: mapDomainError(error) }) }
  }
  const setPreferred = async (source: Source) => {
    try {
      await window.auri.sources.setPreferred({ sourceId: source.id })
      refreshData()
      showToast({ kind: 'success', message: 'Fonte definida como preferida.' })
    } catch (error) { showToast({ kind: 'error', message: mapDomainError(error) }) }
  }
  const changeSearch = (value: string) => {
    setSearch(value)
    setDomainLimit(PAGE_SIZE)
    setSourceLimit(PAGE_SIZE)
    if (contentRef.current) contentRef.current.scrollTop = 0
  }

  return <div className="page library-page library-sources">
    <header className="page-header"><div><span className="page-kicker">Sua coleção</span><h1>Biblioteca</h1></div></header>
    <LibraryViews view="sources" />
    <div className="library-toolbar">
      <div className="search-field"><label className="sr-only" htmlFor="library-sources-search">Pesquisar fontes</label><span aria-hidden="true">⌕</span>
        <input id="library-sources-search" ref={searchRef} value={search} onChange={(event) => changeSearch(event.target.value)} placeholder="Pesquisar domínios, obras ou fontes…" />
        {search && <IconButton type="button" className="search-field__clear" icon="x-circle" label="Limpar pesquisa" onClick={() => { changeSearch(''); searchRef.current?.focus() }} />}
        <kbd>/</kbd>
      </div>
    </div>
    <div className="sr-only" role="status">
      {deferredSearch.trim() && entries && !loadError ? (groups.length ? `${groups.length} ${groups.length === 1 ? 'domínio encontrado' : 'domínios encontrados'}` : 'Nenhuma fonte corresponde à pesquisa.') : ''}
    </div>
    <div className="library-sources__content" ref={contentRef} onScroll={recordSnapshot} aria-busy={search !== deferredSearch || undefined}>
      {loadError ? <ErrorState title="Não foi possível carregar as fontes." onRetry={() => void load()} />
        : !entries ? <LoadingState label="Carregando fontes…" />
        : !groups.length ? <EmptyState title={entries.length ? 'Nenhuma fonte corresponde à pesquisa.' : 'Nenhuma fonte cadastrada.'}
          description={entries.length ? 'Tente outro domínio, título ou nome de fonte.' : 'Adicione um endereço de leitura na seção Fontes de uma obra.'} />
        : <>
          {groups.slice(0, visibleDomains).map((group) => <SourceGroup key={group.domain ?? ''} group={group} open={domain === group.domain} limit={sourceLimit}
            onToggle={() => { setDomain(domain === group.domain ? undefined : group.domain); setSourceLimit(PAGE_SIZE) }}
            onMore={() => setSourceLimit((current) => current + PAGE_SIZE)}>
            {(entry) => {
              const { source, workTitle, duplicate, lastUsed } = entry
              const label = source.name || entry.domain || 'Fonte sem nome'
              const url = readingSourceUrl(source)
              const metadata = [
                source.name && source.name !== group.domain ? source.name : null,
                source.isPreferred ? 'Preferida' : null,
                source.status !== 'active' ? SOURCE_STATUS[source.status] : null,
                duplicate ? 'Possível duplicata' : null,
                lastUsed !== null ? `Último uso em ${DATE_FORMAT.format(lastUsed)}` : null,
                url ? null : 'URL indisponível'
              ].filter(Boolean).join(' · ')
              return <article key={source.id} data-source-id={source.id} className="library-source-row">
                <div className="library-source-row__copy">
                  <strong>{workTitle}</strong>
                  {metadata && <span>{metadata}</span>}
                </div>
                <KeyboardMenu className="source-menu" label={`Ações da fonte ${label} de ${workTitle}`}>
                  <button onClick={() => openWork(entry)}>Abrir obra</button>
                  <button disabled={!url} onClick={() => void openUrl(source)}>Abrir página da obra</button>
                  <button onClick={() => setDetails(entry)}>Ver detalhes</button>
                  <button onClick={() => setEditing(source)}>Editar fonte</button>
                  {!source.isPreferred && source.status === 'active' && <button onClick={() => void setPreferred(source)}>Definir como preferida</button>}
                </KeyboardMenu>
              </article>
            }}
          </SourceGroup>)}
          {visibleDomains < groups.length && <ShowMore label="Mostrar mais domínios" selector=".library-source-group h2 button" offset={visibleDomains} onMore={() => setDomainLimit(visibleDomains + PAGE_SIZE)} />}
        </>}
    </div>
    <Dialog open={details !== null} title="Detalhes da fonte" description={details?.workTitle} onClose={() => setDetails(null)}
      footer={<Button data-dialog-initial-focus onClick={() => setDetails(null)}>Fechar</Button>}>
      {details && <SourceDetails entry={details} />}
    </Dialog>
    {editing && <SourceDialog open workId={editing.workId} source={editing} onClose={() => setEditing(null)} onSaved={refreshData} />}
  </div>
}

function SourceGroup({ group, open, limit, onToggle, onMore, children }: {
  group: LibrarySourceGroup
  open: boolean
  limit: number
  onToggle(): void
  onMore(): void
  children(entry: IndexedLibrarySource): React.ReactNode
}) {
  const id = useId()
  const { entries, workCount, preferredCount, lastUsed } = group
  const metadata = [`${workCount} ${workCount === 1 ? 'obra' : 'obras'}`, `${entries.length} ${entries.length === 1 ? 'fonte' : 'fontes'}`]
  if (preferredCount) metadata.push(`${preferredCount} ${preferredCount === 1 ? 'preferida' : 'preferidas'}`)
  if (lastUsed !== null) metadata.push(`Último uso em ${DATE_FORMAT.format(lastUsed)}`)
  return <section className="library-source-group">
    <h2><button id={`${id}-heading`} type="button" aria-expanded={open} aria-controls={id} onClick={onToggle}>
      <strong>{group.domain ?? 'Sem domínio'}</strong>
      <span>{metadata.join(' · ')}</span>
      <Icon name={open ? 'chevron-up' : 'chevron-down'} />
    </button></h2>
    <div id={id} hidden={!open} aria-labelledby={`${id}-heading`}>
      {open && <>
        {entries.slice(0, limit).map(children)}
        {limit < entries.length && <ShowMore label="Mostrar mais fontes" selector=".library-source-row button[aria-haspopup='menu']" offset={limit} onMore={onMore} />}
      </>}
    </div>
  </section>
}

function ShowMore({ label, selector, offset, onMore }: { label: string; selector: string; offset: number; onMore(): void }) {
  return <Button onClick={(event) => {
    const list = event.currentTarget.parentElement
    onMore()
    requestAnimationFrame(() => list?.querySelectorAll<HTMLElement>(selector)[offset]?.focus())
  }}>{label}</Button>
}

function SourceDetails({ entry }: { entry: IndexedLibrarySource }) {
  const contentRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const [scrollable, setScrollable] = useState(false)
  const { source, domain, lastUsed, duplicate } = entry
  useLayoutEffect(() => {
    const content = contentRef.current
    const list = listRef.current
    if (!content || !list) return
    const update = () => setScrollable(content.scrollHeight > content.clientHeight)
    const observer = new ResizeObserver(update)
    observer.observe(content)
    observer.observe(list)
    update()
    return () => observer.disconnect()
  }, [])
  const fields = [
    ['Nome', source.name], ['Domínio', domain ?? 'Sem domínio'],
    ['Estado', source.isPreferred ? `${SOURCE_STATUS[source.status]} · Preferida` : SOURCE_STATUS[source.status]],
    ['Idioma', source.language], ['Grupo de tradução', source.translatorGroup],
    ['URL da obra', source.seriesUrl], ['Última URL usada', source.lastReadUrl],
    ['Último uso', lastUsed === null ? null : DATE_FORMAT.format(lastUsed)]
  ]
  return <div ref={contentRef} className="library-source-details__scroll"
    tabIndex={scrollable ? 0 : undefined} role={scrollable ? 'region' : undefined}
    aria-label={scrollable ? 'Informações da fonte' : undefined}>
    <div ref={listRef}>
      <dl className="settings-info-list library-source-details">
        {fields.filter(([, value]) => value).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      {duplicate && <p className="muted-copy">Há outra fonte com endereço igual ou semelhante na Biblioteca.</p>}
      {!readingSourceUrl(source) && <p className="muted-copy">Esta fonte não tem um endereço de leitura válido.</p>}
    </div>
  </div>
}
