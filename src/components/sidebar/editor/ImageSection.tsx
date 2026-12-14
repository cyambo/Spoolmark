import { useRef } from 'react'
import type { AppStore } from '../../../hooks/useAppStore'
import type { Sticker } from '../../../types'
import { TextStickerForm } from '../TextStickerForm'
import { More, Section, type OpenHelp } from '../ui'

export function ImageSection({
  store,
  sticker,
  onHelp,
}: {
  store: AppStore
  sticker: Sticker
  onHelp: OpenHelp
}) {
  const replaceInput = useRef<HTMLInputElement>(null)
  const report = (fallback: string) => (err: unknown) =>
    store.setStatus(err instanceof Error ? err.message : fallback)
  const isText = !!sticker.text
  return (
    <Section id="image" title={isText ? 'Text' : 'Image'} help="image" onHelp={onHelp}>
      <input
        ref={replaceInput}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) void store.replaceStickerImage(sticker.id, file).catch(report('Replace failed'))
          e.target.value = ''
        }}
      />
      {isText && (
        <>
          <TextStickerForm
            key={`${sticker.id}:${JSON.stringify(sticker.text)}`}
            initial={sticker.text}
            submitLabel="Update text"
            onSubmit={(text, css) =>
              store.updateStickerText(sticker.id, text, css).catch(report('Text failed'))
            }
          />
          <p className="hint">
            Updating redraws the text: flips, Drop bg and Flatten are undone.
          </p>
        </>
      )}
      <div className="mode-row">
        <button
          type="button"
          className="btn ghost"
          onClick={() => void store.flipSelectedSticker({ horizontal: true })}
        >
          Flip H
        </button>
        <button
          type="button"
          className="btn ghost"
          onClick={() => void store.flipSelectedSticker({ vertical: true })}
        >
          Flip V
        </button>
        {!isText && (
          <button type="button" className="btn ghost" onClick={() => replaceInput.current?.click()}>
            Replace image
          </button>
        )}
      </div>
      <More id="image" names={isText ? 'Drop bg, Flatten, Replace with image' : 'Drop bg, Flatten'}>
        <div className="mode-row">
          <button
            type="button"
            className="btn ghost"
            onClick={() => void store.dropBackgroundOnSelected().catch(report('Drop bg failed'))}
            title="Make near-white pixels transparent"
          >
            Drop bg
          </button>
          <button
            type="button"
            className="btn ghost"
            onClick={() => void store.flattenColorsOnSelected().catch(report('Flatten failed'))}
            title="Solid colours with hard edges: removes anti-aliasing, so soft edges don't print as an extra colour or a see-through fringe. Best for logos and flat art, not photos."
          >
            Flatten
          </button>
          {isText && (
            <button
              type="button"
              className="btn ghost"
              onClick={() => replaceInput.current?.click()}
              title="Use an image instead: it stops being a text sticker"
            >
              Replace with image
            </button>
          )}
        </div>
      </More>
    </Section>
  )
}
