import { Notification } from 'electron'
import type { NewChapterSummary } from '../services/chapter-tracking/chapter-tracking-service'
import { describeNewChapters } from '../services/chapter-tracking/chapter-auto-check'
import type { DesktopCommandService } from '../services/desktop-command-service'

// O Electron descarta o clique de avisos coletados pelo GC. No Windows, `close` chega quando o aviso
// sai da tela e vai para a Central de notificações, onde ainda pode ser clicado: a referência fica
// até o clique (ou até ser um dos avisos mais antigos).
const MAX_KEPT = 20
const kept: Notification[] = []

/** Aviso do Windows; o clique abre a obra, ou a Biblioteca filtrada quando há várias. */
export function showNewChaptersNotification(works: readonly NewChapterSummary[], desktop: DesktopCommandService): void {
  if (!works.length || !Notification.isSupported()) return
  const { title, body } = describeNewChapters(works)
  const notification = new Notification({ title, body, silent: false })
  kept.push(notification)
  if (kept.length > MAX_KEPT) kept.shift()
  const forget = () => { const index = kept.indexOf(notification); if (index >= 0) kept.splice(index, 1) }
  notification.on('click', () => {
    forget()
    if (works.length === 1) desktop.openWork(works[0].workId, true)
    // As obras ficam fixadas no aviso: o filtro mostra exatamente estas, mesmo depois de vistas.
    else desktop.openChapterUpdates(works.map((work) => work.workId))
  })
  notification.on('failed', forget)
  notification.show()
}
