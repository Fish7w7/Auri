import type { BrowserWindow } from 'electron'
import type { DesktopAddWorkDraft, DesktopChapterUpdates, DesktopWorkChange } from '@shared/contracts'
import type { ChapterCheckState } from '@shared/chapter-tracking'
import { IPC_CHANNELS } from '@shared/constants/ipc-channels'
import {
  activateMainWindow,
  activateMainWindowFromExplicitUserAction
} from '../windows/window-activation'

export interface DesktopCommandServiceOptions {
  focusApplication?: () => void
  platform?: NodeJS.Platform
}

export class DesktopCommandService {
  constructor(
    private readonly getWindow: () => BrowserWindow | null,
    private readonly options: DesktopCommandServiceOptions = {}
  ) {}
  openWork(workId: string, explicitUserAction = false): void { this.sendCommand(IPC_CHANNELS.desktopCommands.openWork, workId, explicitUserAction) }
  openAddWork(draft: DesktopAddWorkDraft): void {
    this.sendCommand(IPC_CHANNELS.desktopCommands.openAddWork, draft, true)
  }
  /** Sempre vem do clique num aviso: traz a janela para a frente como ação do usuário. */
  openChapterUpdates(workIds: readonly string[]): void { this.sendCommand(IPC_CHANNELS.desktopCommands.openChapterUpdates, { workIds: [...workIds] }, true) }
  notifyWorkChanged(change: DesktopWorkChange): void { this.broadcast(IPC_CHANNELS.desktopCommands.workChanged, change) }
  /** Verificação de capítulos iniciada ou concluída fora da tela atual, inclusive a automática. */
  notifyChaptersChanged(state: ChapterCheckState): void { this.broadcast(IPC_CHANNELS.desktopCommands.chaptersChanged, state) }

  private broadcast(channel: string, payload: unknown): void {
    const window = this.getWindow()
    if (!window || window.isDestroyed() || window.webContents.isDestroyed()) return
    const notify = () => {
      if (!window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send(channel, payload)
    }
    if (window.webContents.isLoadingMainFrame()) window.webContents.once('did-finish-load', notify)
    else notify()
  }

  private sendCommand(channel: string, payload: string | DesktopAddWorkDraft | DesktopChapterUpdates, explicitUserAction = false): void {
    const window = this.getWindow()
    if (!window || window.isDestroyed()) throw new Error('A janela principal não está disponível.')
    if (explicitUserAction) {
      activateMainWindowFromExplicitUserAction(window, {
        focusApplication: this.options.focusApplication ?? (() => undefined),
        platform: this.options.platform
      })
    } else activateMainWindow(window)
    if (window.webContents.isLoadingMainFrame()) window.webContents.once('did-finish-load', () => window.webContents.send(channel, payload))
    else window.webContents.send(channel, payload)
  }
}
