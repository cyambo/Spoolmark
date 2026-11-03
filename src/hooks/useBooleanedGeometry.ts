import { useEffect, useRef, useState } from 'react'
import type * as THREE from 'three'
import type { Sticker } from '../types'
import { applyStickerBooleans, stickerNeedsBoolean } from '../lib/stickerBoolean'

function stickerKey(sticker: Sticker) {
  return [
    sticker.id,
    sticker.mode,
    sticker.raiseMm,
    sticker.recessMm,
    sticker.width,
    sticker.height,
    sticker.rotation,
    sticker.position.join(','),
    sticker.normal.join(','),
    sticker.imageDataUrl.length,
    sticker.wrapDeg,
    sticker.projectRes,
  ].join(':')
}

export function useBooleanedGeometry(
  base: THREE.BufferGeometry | null,
  stickers: Sticker[],
) {
  const [geometry, setGeometry] = useState<THREE.BufferGeometry | null>(base)
  const [busy, setBusy] = useState(false)
  const extraRef = useRef<THREE.BufferGeometry | null>(null)
  const key = stickers.map(stickerKey).join('|')

  useEffect(() => {
    if (!base) {
      setGeometry(null)
      return
    }
    if (!stickers.some(stickerNeedsBoolean)) {
      if (extraRef.current) {
        extraRef.current.dispose()
        extraRef.current = null
      }
      setGeometry(base)
      setBusy(false)
      return
    }

    let cancelled = false
    const handle = window.setTimeout(() => {
      setBusy(true)
      void applyStickerBooleans(base, stickers)
        .then((result) => {
          if (cancelled) {
            if (result.geometry !== base) result.geometry.dispose()
            return
          }
          if (extraRef.current && extraRef.current !== result.geometry) {
            extraRef.current.dispose()
          }
          extraRef.current = result.geometry === base ? null : result.geometry
          setGeometry(result.geometry)
        })
        .catch(() => {
          if (!cancelled) setGeometry(base)
        })
        .finally(() => {
          if (!cancelled) setBusy(false)
        })
    }, 160)

    return () => {
      cancelled = true
      window.clearTimeout(handle)
    }
  }, [base, key, stickers])

  useEffect(
    () => () => {
      extraRef.current?.dispose()
    },
    [],
  )

  return { geometry: geometry ?? base, busy }
}
