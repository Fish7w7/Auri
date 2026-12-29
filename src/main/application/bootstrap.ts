import { net, type App } from 'electron'
import { join } from 'node:path'
import type { AppContext } from '../app/create-app-context'
import { createAppContext } from '../app/create-app-context'
import { shouldRestoreWindowForSecondInstance } from '../app/native-bridge-startup'
import { registerIpcHandlers } from '../ipc/register-ipc-handlers'
import type { NamedPipeBridgeServer } from '../bridge/named-pipe-server'
import { startDesktopBridge } from '../bridge/desktop-bridge'
import { DesktopCommandService } from '../services/desktop-command-service'
import { ChapterAutoCheckService } from '../services/chapter-tracking/chapter-auto-check'
import { showNewChaptersNotification } from '../windows/chapter-notifications'
import { readStoredSettings } from '../services/settings-service'
import { StartupIntroStore } from '../app/startup-intro'
import type { MainWindowOptions } from '../windows/create-main-window'
import { MainWindowController } from '../windows/main-window-controller'
import type { MainProcessEnvironment } from './environment'
import { startApplicationBackgroundTasks } from './background-tasks'
import { showStartupRecovery } from './startup-recovery'
import { assertE2EUserData } from '../app/e2e-user-data'

type SmokeRuntime = typeof import('../smoke/smoke-runtime')

export class MainProcessRuntime {
  private context: AppContext | null = null
  private windowController: MainWindowController | null = null
  private bridge: NamedPipeBridgeServer | null = null
  private chapterAutoCheck: ChapterAutoCheckService | null = null
  private removeChapterEvents: (() => void) | null = null
  private unregisterIpc: (() => void) | null = null
  private smoke: SmokeRuntime | null = null
  private introStore: StartupIntroStore | null = null
  private disposed = false
  private startupFailed = false
  private resolveServices!: (ready: boolean) => void
  private readonly servicesReady = new Promise<boolean>((resolve) => { this.resolveServices = resolve })

  constructor(
    private readonly app: App,
    private readonly environment: MainProcessEnvironment
  ) {}

  async start(): Promise<void> {
    if (this.disposed) return
    try {
      if (this.environment.e2eUserDataPath) assertE2EUserData(this.app, this.environment.e2eUserDataPath)
      const foreground = !this.environment.isAutomatedRuntime && !this.environment.isNativeBridgeStart
      if (foreground) {
        this.windowController = new MainWindowController(this.app)
        this.windowController.create({
          showWhenReady: () => !this.disposed && !this.startupFailed,
          intro: this.prepareIntro(),
          servicesReady: this.servicesReady
        })
      }
      this.smoke = this.environment.isAutomatedRuntime ? await import('../smoke/smoke-runtime') : null
      if (this.disposed) return
      const context = await createAppContext(
        this.app,
        this.smoke?.createSmokeAppContextOptions(this.environment) ?? {}
      )
      if (this.disposed) {
        context.dispose()
        return
      }
      this.context = context
      this.smoke?.emitInitialSmokeUpdate(this.environment)

      if (this.smoke && await this.smoke.runHeadlessSmoke(this.app, this.context, this.environment)) return

      this.unregisterIpc = registerIpcHandlers(
        this.context.services,
        this.context.logger,
        this.smoke?.createSmokeIpcOptions(this.app, this.context, this.environment)
      )
      startApplicationBackgroundTasks(this.context, this.environment)
      this.smoke?.prepareScreenshotFixture(this.context, this.environment)

      this.windowController ??= new MainWindowController(this.app)
      this.windowController.attachSettings(context.services.settings)
      const mainWindow = this.windowController.getWindow() ?? this.windowController.create({
        showWhenReady: !this.environment.isApplicationSmoke && !this.environment.isSettingsScrollSmoke && !this.environment.isNativeBridgeStart,
        keepRenderingWhenHidden: this.environment.isApplicationSmoke || this.environment.isScreenshotSmoke || this.environment.isSettingsScrollSmoke
      })
      this.resolveServices(true)
      this.rememberIntroWorks()

      if (!this.environment.isAutomatedRuntime) {
        const desktop = new DesktopCommandService(
          () => this.windowController?.getWindow() ?? null,
          { focusApplication: () => this.app.focus() }
        )
        const bridge = await startDesktopBridge({
          appVersion: this.app.getVersion(),
          userDataPath: this.app.getPath('userData'),
          isPackaged: this.app.isPackaged,
          context: this.context,
          desktop
        })
        try { this.startChapterAutoCheck(context, desktop) } catch (error) {
          // Sem verificação automática o app continua funcionando; a manual segue disponível.
          context.logger.error('chapters', 'Não foi possível iniciar a verificação automática.', {
            event: 'chapters.auto_check_start_failed', errorCode: error instanceof Error ? error.name : 'UNKNOWN'
          })
        }
        if (this.disposed) {
          bridge.close()
          return
        }
        this.bridge = bridge
      }

      this.smoke?.registerSmokeRunners(mainWindow, this.environment)
    } catch (error) {
      if (this.disposed) return
      this.startupFailed = true
      this.resolveServices(false)
      this.windowController?.getWindow()?.hide()
      if (this.environment.e2eUserDataPath) {
        this.dispose()
        console.error('[auri:e2e] Inicialização interrompida; sem fallback ou recuperação automática.', error)
        this.app.exit(1)
        throw error
      }
      await showStartupRecovery(error)
    }
  }

  activate(): void {
    if (this.disposed || this.startupFailed) return
    if (this.context) this.windowController?.createIfMissing()
    else this.windowController?.activateExisting()
  }

  /** Verificação automática de capítulos e o aviso do Windows; só na execução normal do app. */
  private startChapterAutoCheck(context: AppContext, desktop: DesktopCommandService): void {
    const { chapters, chapterAlerts, settings } = context.services
    this.removeChapterEvents = chapters.onCheckEvent((event) => desktop.notifyChaptersChanged(event.state))
    // Perfis de desenvolvimento podem antecipar a primeira rodada; o app instalado sempre espera.
    const delay = Number(process.env.AURI_CHAPTER_AUTO_CHECK_DELAY_MS)
    this.chapterAutoCheck = new ChapterAutoCheckService(chapters, settings, chapterAlerts, context.logger, {
      isOnline: () => net.isOnline(),
      notify: (works) => showNewChaptersNotification(works, desktop),
      startDelayMs: !this.app.isPackaged && Number.isFinite(delay) && delay >= 0 ? delay : undefined
    })
    this.chapterAutoCheck.start()
  }

  handleSecondInstance(commandLine: readonly string[]): void {
    if (this.startupFailed || !shouldRestoreWindowForSecondInstance(commandLine)) return
    this.windowController?.activateExisting()
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.resolveServices(false)
    this.bridge?.close()
    this.chapterAutoCheck?.dispose()
    this.removeChapterEvents?.()
    this.chapterAutoCheck = null
    this.removeChapterEvents = null
    this.windowController?.beginQuit()
    this.unregisterIpc?.()
    this.rememberIntroWorks()
    this.context?.dispose()
    this.windowController?.dispose()
    this.bridge = null
    this.unregisterIpc = null
    this.context = null
    this.windowController = null
    this.smoke = null
  }

  private prepareIntro(): MainWindowOptions['intro'] {
    const userData = this.app.getPath('userData')
    const store = this.introStore = new StartupIntroStore(userData)
    let enabled = true
    try { enabled = readStoredSettings(join(userData, 'settings.json')).cinematicIntro } catch { /* sem preferências legíveis, vale o padrão: com abertura */ }
    return { kind: enabled ? store.kind() : null, loadCovers: () => store.loadCovers() }
  }

  /** Deixa pronta a lista de obras da próxima abertura, que começa antes de o banco abrir. */
  private rememberIntroWorks(): void {
    if (!this.context || this.environment.isAutomatedRuntime) return
    try {
      this.introStore ??= new StartupIntroStore(this.app.getPath('userData'))
      this.introStore.remember(this.context.services.library.queryWorks({}))
    } catch { /* a abertura é decorativa e não pode interromper o app */ }
  }
}
