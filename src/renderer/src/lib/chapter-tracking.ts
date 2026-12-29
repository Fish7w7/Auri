import { ACCUMULATED_CHAPTERS, type ChapterCheckFailure, type ChapterCheckState, type ChapterOverview, type ChapterTracking } from '@shared/chapter-tracking'

export const CHAPTER_FAILURE_LABELS: Record<ChapterCheckFailure, string> = {
  offline: 'sem conexão com a internet',
  timeout: 'o site demorou demais para responder',
  blocked: 'o site bloqueou a consulta',
  login_required: 'a fonte só mostra a lista desta obra para contas cadastradas',
  restricted: 'o site restringiu esta obra e não a mostra ao público',
  rate_limited: 'o site limitou as consultas; tente mais tarde',
  not_found: 'a obra não foi encontrada no endereço salvo',
  site_error: 'o site não respondeu corretamente',
  unreadable: 'a resposta do site não foi reconhecida',
  incomplete: 'o site não informou a lista completa'
}

/** O que a pessoa pode fazer em cada caso; falhas passageiras compartilham o mesmo conselho. */
const FAILURE_GROUPS: ReadonlyArray<{ id: string; title: string; advice: string; reasons: readonly ChapterCheckFailure[] }> = [
  { id: 'login', title: 'Exigem conta no site', advice: 'Abra a página da obra no navegador, com sua conta, e use Enviar capítulos ao Auri na extensão.', reasons: ['login_required'] },
  { id: 'address', title: 'Endereço não encontrado', advice: 'A obra pode ter mudado de endereço. Abra os detalhes e corrija a fonte.', reasons: ['not_found'] },
  { id: 'restricted', title: 'Restritas pelo site', advice: 'O site não mostra estas obras ao público no momento. O Auri tenta de novo na próxima verificação.', reasons: ['restricted'] },
  { id: 'temporary', title: 'Falha passageira', advice: 'Verifique de novo mais tarde.', reasons: ['offline', 'timeout', 'blocked', 'rate_limited', 'site_error', 'unreadable', 'incomplete'] }
]

export function groupChapterFailures(failures: ChapterOverview['failures']) {
  return FAILURE_GROUPS.flatMap(({ reasons, ...group }) => {
    const works = failures.filter((failure) => reasons.includes(failure.reason))
    return works.length ? [{ ...group, works }] : []
  })
}

export type ChapterTone = 'accumulated' | 'pending' | 'neutral' | 'muted' | 'warning'

export interface ChapterCountLabel {
  text: string
  tone: ChapterTone
  /** A última tentativa falhou e a contagem vem de uma verificação anterior. */
  stale: boolean
}

export interface ChapterTrackingView {
  tone: ChapterTone
  headline: string
  detail: string
}

/** Rótulo curto para cartões, linhas e resultados de busca. */
export function chapterCountLabel(tracking: ChapterTracking | undefined): ChapterCountLabel | null {
  if (!tracking || tracking.support !== 'verifiable') return null
  const { pending, failure } = tracking
  const stale = failure !== null && pending !== null
  if (!pending) return failure ? { text: 'falhou', tone: 'warning', stale: false } : { text: 'não verificado', tone: 'muted', stale: false }
  switch (pending.kind) {
    case 'pending': return {
      text: `${pending.count}${pending.atLeast ? '+' : ''} pra ler`,
      tone: pending.count >= ACCUMULATED_CHAPTERS ? 'accumulated' : 'pending',
      stale
    }
    case 'up_to_date': return { text: 'em dia', tone: 'neutral', stale }
    case 'no_progress': return { text: `${pending.available} disponíveis`, tone: 'neutral', stale }
    case 'unknown': return null
  }
}

export function formatCheckTime(value: string, now = new Date()): string {
  const date = new Date(value)
  const time = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000)
  if (days === 0) return `hoje, ${time}`
  if (days === 1) return `ontem, ${time}`
  return `${date.toLocaleDateString('pt-BR', date.getFullYear() === now.getFullYear() ? { day: '2-digit', month: '2-digit' } : undefined)}, ${time}`
}

/** Texto completo, para os detalhes da obra e dicas de cartão. */
export function describeChapterTracking(tracking: ChapterTracking, now = new Date()): ChapterTrackingView {
  const { sourceName, pending, checkedAt, failure } = tracking
  if (tracking.support !== 'verifiable') {
    const reason = tracking.support === 'not_permitted'
      ? `${sourceName} não autoriza consultas por aplicativos`
      : `${sourceName} ainda não é compatível`
    const alternative = tracking.alternativeSourceName ? `. ${tracking.alternativeSourceName} pode ser verificada se for a fonte preferida` : ''
    return { tone: 'muted', headline: 'Sem verificação automática', detail: reason + alternative }
  }
  if (!pending || !checkedAt) {
    return failure
      ? { tone: 'warning', headline: 'Não foi possível verificar', detail: `${sourceName} · ${CHAPTER_FAILURE_LABELS[failure.reason]}` }
      : { tone: 'muted', headline: 'Capítulos não verificados', detail: sourceName }
  }
  const tone = pending.kind !== 'pending' ? 'neutral' : pending.count >= ACCUMULATED_CHAPTERS ? 'accumulated' : 'pending'
  return failure
    ? { tone, headline: pendingHeadline(pending), detail: `${sourceName} · resultado de ${formatCheckTime(checkedAt, now)}. A última tentativa falhou: ${CHAPTER_FAILURE_LABELS[failure.reason]}` }
    : { tone, headline: pendingHeadline(pending), detail: `${sourceName} · verificado ${formatCheckTime(checkedAt, now)}` }
}

export function formatCheckProgress(state: ChapterCheckState): string {
  return state.total > 1 ? `Verificando ${state.done} de ${state.total}…` : 'Verificando…'
}

function pendingHeadline(pending: NonNullable<ChapterTracking['pending']>): string {
  switch (pending.kind) {
    case 'pending': {
      const count = `${pending.count} ${pending.count === 1 ? 'capítulo' : 'capítulos'} pra ler`
      return pending.atLeast ? `Pelo menos ${count}` : count
    }
    case 'up_to_date': return pending.unnumbered ? 'Em dia nos capítulos numerados' : 'Em dia'
    case 'no_progress': return pending.available === 1 ? '1 capítulo disponível' : `${pending.available} capítulos disponíveis`
    case 'unknown': return 'Progresso sem número para comparar'
  }
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}
