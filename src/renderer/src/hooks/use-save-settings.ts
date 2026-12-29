import { useCallback } from 'react'
import type { UpdateSettingsRequest } from '@shared/contracts'
import { useAppContext } from '../app/app-context'
import { useToast } from '../components/ui/Toast'

/** As preferências são salvas na hora; se o arquivo não puder ser gravado, a pessoa fica sabendo. */
export function useSaveSettings(): (patch: UpdateSettingsRequest) => void {
  const { updateSettings } = useAppContext()
  const { showToast } = useToast()
  return useCallback((patch) => {
    void updateSettings(patch).catch(() => showToast({ kind: 'error', message: 'Não foi possível salvar esta configuração. Tente de novo.', dedupeKey: 'settings-save' }))
  }, [showToast, updateSettings])
}
