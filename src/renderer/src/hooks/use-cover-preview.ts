import { useEffect, useState } from 'react'
import type { CoverResult } from '@shared/contracts'
import { useDebouncedValue } from './use-debounced-value'

const EMPTY_PREVIEW: CoverResult = { state: 'placeholder', dataUrl: null, source: 'none', cached: false }

/** Prévia de uma capa remota ainda não salva, sem uma consulta por tecla digitada. */
export function useCoverPreview(url: string): CoverResult {
  const debouncedUrl = useDebouncedValue(url, 420)
  const [preview, setPreview] = useState<CoverResult>(EMPTY_PREVIEW)
  useEffect(() => {
    let active = true
    if (!debouncedUrl.trim()) { setPreview(EMPTY_PREVIEW); return () => { active = false } }
    setPreview({ ...EMPTY_PREVIEW, source: 'remote' })
    void window.auri.covers.preview({ url: debouncedUrl }).then((result) => { if (active) setPreview(result) }).catch(() => { if (active) setPreview({ ...EMPTY_PREVIEW, state: 'error', source: 'remote' }) })
    return () => { active = false }
  }, [debouncedUrl])
  return preview
}
