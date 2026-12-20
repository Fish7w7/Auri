import { navigateToWork } from './navigation'

const FIX_SOURCE_EVENT = 'auri:fix-source'
let pendingSourceId: string | null = null

/** Abre os detalhes da obra já com a edição do endereço daquela fonte. */
export function requestSourceFix(workId: string, sourceId: string): void {
  pendingSourceId = sourceId
  if (location.hash === `#/work/${workId}`) window.dispatchEvent(new CustomEvent(FIX_SOURCE_EVENT))
  else navigateToWork(workId, 'direct')
}

export function consumeSourceFix(): string | null {
  const sourceId = pendingSourceId
  pendingSourceId = null
  return sourceId
}

export function subscribeToSourceFix(listener: () => void): () => void {
  window.addEventListener(FIX_SOURCE_EVENT, listener)
  return () => window.removeEventListener(FIX_SOURCE_EVENT, listener)
}
