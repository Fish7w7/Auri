import { Notification } from 'electron'
import type { NewChapterSummary } from '../services/chapter-tracking/chapter-tracking-service'
import { describeNewChapters } from '../services/chapter-tracking/chapter-auto-check'
import type { DesktopCommandService } from '../services/desktop-command-service'

// O Electron descarta o clique de avisos coletados pelo GC; a referência vive até o aviso sumir.
const visible = new Set<Notification>()

/** Aviso do Windows; o clique abre a obra, ou a Biblioteca filtrada quando há várias. */
export function showNewChaptersNotification(works: readonly NewChapterSummary[], desktop: DesktopCommandService): void {
  if (!works.length || !Notification.isSupported()) return
  const { title, body } = describeNewChapters(works)
  const notification = new Notification({ title, body, silent: false })
  visible.add(notification)
  const forget = () => visible.delete(notification)
  notification.on('click', () => {
    forget()
    if (works.length === 1) desktop.openWork(works[0].workId)
    else desktop.openChapterUpdates()
  })
  notification.on('close', forget)
  notification.on('failed', forget)
  notification.show()
}
