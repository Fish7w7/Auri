/// <reference types="vite/client" />

import type { AuriApi } from '@shared/contracts'
import type { StartupIntroKind } from '@shared/startup-intro'

declare global {
  interface Window {
    auri: AuriApi
    auriStartup?: {
      intro: StartupIntroKind | null
      loadIntroCovers(): Promise<string[]>
      waitForServices(): Promise<boolean>
    }
  }
}

export {}

