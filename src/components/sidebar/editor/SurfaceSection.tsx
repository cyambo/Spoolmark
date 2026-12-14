import { useMemo } from 'react'
import * as THREE from 'three'
import type { AppStore } from '../../../hooks/useAppStore'
import {
  projectStickerFieldCached,
  stickerWrapDeg,
  wrapSideAngles,
} from '../../../lib/stickerProjection'
import type { Sticker } from '../../../types'
import { Reason, Section, SliderField, type OpenHelp } from '../ui'

export function SurfaceSection({
  store,
  sticker,
  geometry,
  onHelp,
}: {
  store: AppStore
  sticker: Sticker
  geometry: THREE.BufferGeometry | null
  onHelp: OpenHelp
}) {
  const mapping = sticker.mapping ?? 'project'
  const wrap = mapping === 'wrap'
  // Wrap: which sides run 90° or more round the model (measured without the
  // back cut, on a coarse grid) — only those need "Don't wrap to back".
  const { position, normal, rotation, width, height } = sticker
  const wrapBackSides = useMemo(() => {
    if (!geometry || !wrap) return []
    const field = projectStickerFieldCached(
      geometry,
      { position, normal, rotation, width, height, mapping: 'wrap' },
      48,
    )
    const angles = wrapSideAngles(field)
    return (Object.keys(angles) as (keyof typeof angles)[]).filter((side) => angles[side] >= 90)
  }, [geometry, wrap, position, normal, rotation, width, height])
  const canCutBack = wrapBackSides.length > 0 || !!sticker.noWrapBack

  return (
    <Section id="surface" title="Surface" help="surface" onHelp={onHelp}>
      <div className="mode-row" role="group" aria-label="How the sticker goes on">
        {(
          [
            {
              id: 'wrap',
              label: 'Wrap',
              title: 'Lay it on the surface like vinyl — follows curves all the way round',
            },
            {
              id: 'project',
              label: 'Project',
              title: 'Shoot it straight along the surface normal — best on rough, bumpy models',
            },
          ] as const
        ).map((m) => (
          <button
            key={m.id}
            type="button"
            title={m.title}
            className={`chip ${mapping === m.id ? 'on' : ''}`}
            aria-pressed={mapping === m.id}
            onClick={() => store.updateSticker(sticker.id, { mapping: m.id }, { record: true })}
          >
            {m.label}
          </button>
        ))}
      </div>
      {wrap ? (
        <>
          <div className="mode-row">
            <button
              type="button"
              className={`chip ${sticker.noWrapBack ? 'on' : ''}`}
              aria-pressed={!!sticker.noWrapBack}
              disabled={!canCutBack}
              title="Stop the sticker where the surface turns more than 90° away, instead of wrapping round onto the back"
              onClick={() =>
                store.updateSticker(
                  sticker.id,
                  { noWrapBack: sticker.noWrapBack ? undefined : true },
                  { record: true },
                )
              }
            >
              Don't wrap to back
            </button>
            {wrapBackSides.length > 0 && (
              <span className="meta">Wraps 90°+ on the {wrapBackSides.join(', ')}</span>
            )}
          </div>
          {!canCutBack && (
            <Reason>
              Not needed here: no side of this sticker runs 90° or more round the model.
            </Reason>
          )}
        </>
      ) : (
        <SliderField
          label={`Edge cut-off (${stickerWrapDeg(sticker)}°)`}
          value={stickerWrapDeg(sticker)}
          min={30}
          max={90}
          step={1}
          onStart={() => store.checkpointHistory()}
          onChange={(v) => store.updateSticker(sticker.id, { wrapDeg: v })}
          note="Where the surface turns further than this from the sticker's direction, it stops."
        />
      )}
    </Section>
  )
}
