import { useEffect, useState } from 'react'
import { exampleAssetUrl, parseExampleManifest } from '../lib/examples'

/**
 * Whether the example gallery has anything in it. The setup's last step only
 * offers "Try an example" when it does, so a first visit never ends in an
 * empty gallery. False while the list loads and when it can't be read.
 */
export function useExamplesAvailable(enabled: boolean): boolean {
  const [available, setAvailable] = useState(false)
  useEffect(() => {
    if (!enabled) return
    let live = true
    fetch(exampleAssetUrl('manifest.json', import.meta.env.BASE_URL), { cache: 'no-cache' })
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .then((text) => live && setAvailable(parseExampleManifest(text).length > 0))
      .catch(() => live && setAvailable(false))
    return () => {
      live = false
    }
  }, [enabled])
  return available
}
