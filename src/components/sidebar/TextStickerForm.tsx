import { useEffect, useMemo, useRef, useState, type InputHTMLAttributes } from 'react'
import { useGoogleFontsAllowed } from '../../hooks/usePreferences'
import type { AppStore } from '../../hooks/useAppStore'
import type { StickerText, TextFontSource } from '../../types'
import {
  BUILTIN_TEXT_FONTS,
  builtinFontLabel,
  COMMON_SYSTEM_FONTS,
  FONT_FILE_ACCEPT,
  POPULAR_GOOGLE_FONTS,
  canListSystemFonts,
  cleanFontFamily,
  familyToCss,
  isFontAvailable,
  listSystemFonts,
  loadFontFile,
  loadGoogleFamilies,
  loadGoogleFont,
  matchGoogleFamily,
} from '../../lib/textFonts'
import { LETTER_SPACING_MAX, LETTER_SPACING_MIN, OUTLINE_MAX, OUTLINE_MIN } from '../../lib/limits'
import { SliderField } from './ui'
import { loadProjectFont } from '../../lib/projectFonts'
import { colorSwatchDataUrl, DEFAULT_TEXT_COLOR } from '../../lib/stickerImageOps'
import { usePosterizedImage } from '../../hooks/usePosterizedImage'
import { resolveObjectFilament } from '../../lib/objectFilament'
import { clampMaxColors, NEW_STICKER_DEPTH_MM } from '../../lib/stickerDefaults'

/**
 * A font name box with suggestions. The browser only suggests names matching
 * what is in the box, so it empties while in use, to offer every font, and
 * shows the chosen one again on leaving. The choice only changes by typing or
 * picking.
 */
function FontNameInput({
  value,
  onValue,
  placeholder,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
  value: string
  onValue: (value: string) => void
}) {
  /** What the box shows while in use; null shows the chosen font. */
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input
      {...props}
      className="select-input"
      value={draft ?? value}
      placeholder={value || placeholder}
      onFocus={() => setDraft('')}
      // Already focused after a pick, so clicking again offers every font too.
      onClick={() => setDraft('')}
      onBlur={() => setDraft(null)}
      onChange={(e) => {
        setDraft(e.target.value)
        onValue(e.target.value)
      }}
    />
  )
}

/**
 * Text, font, color and weight for a text sticker. Used to add one, and to
 * edit a placed one (it is redrawn from what is set here). The text prints
 * either in one chosen filament or in the closest mix to a picked color.
 */
export function TextStickerForm({
  initial,
  initialFilamentId,
  thicknessMm = NEW_STICKER_DEPTH_MM,
  submitLabel,
  disabled,
  store,
  onCancel,
  onSubmit,
}: {
  /** A placed sticker's text, to edit it; missing for a new sticker. */
  initial?: StickerText
  /** A placed sticker's single filament, when it has one. */
  initialFilamentId?: string
  /** A placed sticker's thickness or Flush depth, which the color match depends on. */
  thicknessMm?: number
  submitLabel: string
  disabled?: boolean
  store: AppStore
  /** In a window: puts Cancel beside the submit button, at the bottom. */
  onCancel?: () => void
  /**
   * The text, the CSS font-family to draw it with (the font is loaded) and the
   * filament to print it in; null matches the text's color.
   */
  onSubmit: (text: StickerText, fontCss: string, filamentId: string | null) => void | Promise<void>
}) {
  const [textValue, setTextValue] = useState(initial?.text ?? '')
  const [textColor, setTextColor] = useState(initial?.color ?? DEFAULT_TEXT_COLOR)
  const [filamentId, setFilamentId] = useState(initialFilamentId ?? null)
  const objectFilament = resolveObjectFilament(store.filaments, store.baseFilamentId)
  // The object's own filament would print nothing.
  const filament =
    store.filaments.find((f) => f.id === filamentId && f.id !== store.baseFilamentId) ?? null
  const swatch = useMemo(() => colorSwatchDataUrl(textColor), [textColor])
  // Matched by the same code as a placed sticker's "As printed".
  const printsAs = usePosterizedImage(
    swatch,
    store.filaments,
    clampMaxColors(16, store.filaments.length),
    !filament,
    objectFilament,
    thicknessMm,
  )
  const [textBold, setTextBold] = useState(initial?.bold ?? true)
  const [align, setAlign] = useState<'left' | 'center' | 'right'>(initial?.align ?? 'left')
  const [letterSpacing, setLetterSpacing] = useState(initial?.letterSpacing ?? 0)
  const [outlineOn, setOutlineOn] = useState(!!initial?.outline)
  const [outlineColor, setOutlineColor] = useState(initial?.outline?.color ?? '#FFFFFF')
  const [outlineWidth, setOutlineWidth] = useState(initial?.outline?.width ?? 6)
  const [fontSource, setFontSource] = useState<TextFontSource>(initial?.fontSource ?? 'builtin')
  const [builtinFont, setBuiltinFont] = useState(
    initial?.fontSource === 'builtin' ? builtinFontLabel(initial.fontName) : BUILTIN_TEXT_FONTS[0]!.label,
  )
  const [systemFont, setSystemFont] = useState(
    initial?.fontSource === 'system' ? initial.fontName : 'Arial',
  )
  const [systemFontList, setSystemFontList] = useState<string[] | null>(null)
  const [googleFont, setGoogleFont] = useState(
    initial?.fontSource === 'google' ? initial.fontName : '',
  )
  const [googleFamilies, setGoogleFamilies] = useState(POPULAR_GOOGLE_FONTS)
  /** Google family that has finished downloading and can be drawn. */
  const [googleLoaded, setGoogleLoaded] = useState<string | null>(null)
  const [googleLoading, setGoogleLoading] = useState(false)
  const [fontError, setFontError] = useState<string | null>(null)
  /** Uploaded font: the file's name and the family it was registered as. */
  const [uploadedFont, setUploadedFont] = useState<{ fileName: string; family: string } | null>(
    () =>
      initial?.fontSource === 'upload' && isFontAvailable(initial.fontName)
        ? { fileName: initial.fontName, family: initial.fontName }
        : null,
  )
  const [busy, setBusy] = useState(false)
  const { projectFonts } = store
  /** The chosen project font, by name; its stickers are saved as 'upload'. */
  const [projectFontName, setProjectFontName] = useState(() =>
    initial?.fontSource === 'upload' ? initial.fontName : null,
  )
  const projectFont =
    fontSource === 'upload' ? projectFonts.find((f) => f.name === projectFontName) : undefined
  /** The registered family of a project font, once the browser has read it. */
  const [projectFamily, setProjectFamily] = useState<{ dataUrl: string; family: string } | null>(null)
  useEffect(() => {
    if (!projectFont) return
    let stale = false
    loadProjectFont(projectFont)
      .then((family) => {
        if (!stale) setProjectFamily({ dataUrl: projectFont.dataUrl, family })
      })
      .catch((err) => setFontError(err instanceof Error ? err.message : 'Font failed to load'))
    return () => {
      stale = true
    }
  }, [projectFont])
  /** The file picked with "Font file…", kept so it can be saved to the project. */
  const [uploadedFile, setUploadedFile] = useState<File | null>(null)
  /** Project font waiting for a second click to be removed, as stickers use it. */
  const [removing, setRemoving] = useState<string | null>(null)
  const projectFontInput = useRef<HTMLInputElement>(null)
  const saveToProject = async (files: File[]) => {
    setFontError(null)
    for (const file of files) {
      try {
        const name = await store.addProjectFont(file)
        setFontSource('upload')
        setProjectFontName(name)
      } catch (err) {
        setFontError(err instanceof Error ? err.message : 'Font failed to load')
      }
    }
  }
  const removeFont = (name: string) => {
    const used = store.stickers.some(
      (s) => s.text?.fontSource === 'upload' && s.text.fontName === name,
    )
    if (used && removing !== name) {
      setRemoving(name)
      return
    }
    setRemoving(null)
    store.removeProjectFont(name)
  }
  const googleAllowed = useGoogleFontsAllowed()
  const fontFileInput = useRef<HTMLInputElement>(null)
  const systemFontFamily = cleanFontFamily(systemFont)
  const typedGoogleFamily = cleanFontFamily(googleFont)
  const googleFontFamily = typedGoogleFamily && matchGoogleFamily(typedGoogleFamily, googleFamilies)
  useEffect(() => {
    if (fontSource !== 'google') return
    // If the list can't be fetched, the popular ones stay and any name can
    // still be typed.
    void loadGoogleFamilies()
      .then(setGoogleFamilies)
      .catch(() => {})
  }, [fontSource])
  const systemFontMissing = useMemo(
    () => fontSource === 'system' && !!systemFontFamily && !isFontAvailable(systemFontFamily),
    [fontSource, systemFontFamily],
  )
  const fontCss =
    fontSource === 'builtin'
      ? (BUILTIN_TEXT_FONTS.find((f) => f.label === builtinFont) ?? BUILTIN_TEXT_FONTS[0]!).css
      : fontSource === 'system'
        ? systemFontFamily
          ? familyToCss(systemFontFamily)
          : null
        : projectFont
          ? projectFamily?.dataUrl === projectFont.dataUrl
            ? familyToCss(projectFamily.family)
            : null
          : fontSource === 'upload'
          ? uploadedFont
            ? familyToCss(uploadedFont.family)
            : null
          : googleLoaded && googleLoaded === googleFontFamily
            ? familyToCss(googleLoaded)
            : null

  const fetchGoogleFont = async (): Promise<string | null> => {
    if (!googleFontFamily) {
      setFontError('Enter a Google Fonts family name')
      return null
    }
    if (googleLoaded === googleFontFamily) return familyToCss(googleFontFamily)
    setGoogleLoading(true)
    setFontError(null)
    try {
      await loadGoogleFont(googleFontFamily)
      setGoogleLoaded(googleFontFamily)
      return familyToCss(googleFontFamily)
    } catch (err) {
      setFontError(err instanceof Error ? err.message : 'Font failed to load')
      return null
    } finally {
      setGoogleLoading(false)
    }
  }

  const fontName =
    fontSource === 'builtin'
      ? builtinFont
      : fontSource === 'system'
        ? systemFontFamily
        : fontSource === 'google'
          ? googleFontFamily
          : (projectFont?.name ?? uploadedFont?.family ?? '')

  const submit = async () => {
    const css = fontSource === 'google' ? await fetchGoogleFont() : fontCss
    if (!css || !fontName) return
    setBusy(true)
    try {
      // One filament for the whole sticker would print the outline in it too,
      // so with an outline the letters take the filament's color and both
      // colors are matched.
      await onSubmit(
        {
          text: textValue,
          color: outlineOn && filament ? filament.color.toUpperCase() : textColor,
          bold: textBold,
          fontSource,
          fontName,
          ...(align !== 'left' ? { align } : {}),
          ...(letterSpacing ? { letterSpacing } : {}),
          ...(outlineOn ? { outline: { color: outlineColor, width: outlineWidth } } : {}),
        },
        css,
        outlineOn ? null : (filament?.id ?? null),
      )
    } finally {
      setBusy(false)
    }
  }

  const submitButton = (
    <button
      type="button"
      className="btn"
      disabled={
        disabled ||
        busy ||
        !textValue.trim() ||
        googleLoading ||
        (fontSource === 'system' && !systemFontFamily) ||
        (fontSource === 'upload' && !fontCss)
      }
      onClick={() => void submit()}
    >
      {submitLabel}
    </button>
  )

  return (
    <div className="text-sticker-panel">
      <label>
        Text
        <textarea
          rows={2}
          value={textValue}
          placeholder="Name, logo wordmark…"
          onChange={(e) => setTextValue(e.target.value)}
        />
      </label>
      {/* Together, so a wide panel can put them beside the text. */}
      <div className="font-part">
        <label>
          Font
          <select
            className="select-input"
            value={projectFont ? `project:${projectFont.name}` : fontSource}
            onChange={(e) => {
              const value = e.target.value
              const name = value.startsWith('project:') ? value.slice('project:'.length) : null
              setFontSource(name ? 'upload' : (value as TextFontSource))
              setProjectFontName(name)
              setFontError(null)
            }}
          >
            <option value="builtin">Built-in</option>
            <option value="system">Installed on this computer</option>
            {/* Kept for a sticker that already uses one, so the form still says so. */}
            {(googleAllowed || fontSource === 'google') && (
              <option value="google" disabled={!googleAllowed}>
                {googleAllowed ? 'Google Fonts' : 'Google Fonts (off in Preferences)'}
              </option>
            )}
            <option value="upload">Font file…</option>
            {projectFonts.length > 0 && (
              <optgroup label="Project fonts">
                {projectFonts.map((f) => (
                  <option key={f.name} value={`project:${f.name}`}>
                    {f.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </label>
        {fontSource === 'builtin' && (
          <select
            className="select-input"
            aria-label="Built-in font"
            value={builtinFont}
            onChange={(e) => setBuiltinFont(e.target.value)}
          >
            {BUILTIN_TEXT_FONTS.map((f) => (
              <option key={f.label} value={f.label}>
                {f.label}
              </option>
            ))}
          </select>
        )}
        {fontSource === 'system' && (
          <>
            <div className="font-name-row">
              <FontNameInput
                aria-label="Installed font name"
                list="text-sticker-system-fonts"
                value={systemFont}
                placeholder="Font name, e.g. Futura"
                onValue={setSystemFont}
              />
              {canListSystemFonts() && !systemFontList && (
                <button
                  type="button"
                  className="btn ghost"
                  title="Ask the browser for the list of fonts installed on this computer"
                  onClick={() => {
                    setFontError(null)
                    listSystemFonts()
                      .then(setSystemFontList)
                      .catch(() => setFontError('Font list not available; type a font name instead'))
                  }}
                >
                  List fonts
                </button>
              )}
            </div>
            <datalist id="text-sticker-system-fonts">
              {(systemFontList ?? COMMON_SYSTEM_FONTS).map((f) => (
                <option key={f} value={f} />
              ))}
            </datalist>
            {systemFontMissing && (
              <p className="hint warn">
                “{systemFontFamily}” isn't installed here; the text would use a fallback font.
              </p>
            )}
          </>
        )}
        {fontSource === 'google' && (
          <>
            <div className="font-name-row">
              <FontNameInput
                aria-label="Google Fonts family"
                list="text-sticker-google-fonts"
                value={googleFont}
                placeholder="Family name, e.g. Bebas Neue"
                onValue={(name) => {
                  setGoogleFont(name)
                  setFontError(null)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void fetchGoogleFont()
                }}
              />
              <button
                type="button"
                className="btn ghost"
                disabled={
                  !googleAllowed ||
                  googleLoading ||
                  !googleFontFamily ||
                  googleLoaded === googleFontFamily
                }
                onClick={() => void fetchGoogleFont()}
              >
                {googleLoading ? 'Loading…' : 'Load'}
              </button>
            </div>
            <datalist id="text-sticker-google-fonts">
              {googleFamilies.map((f) => (
                <option key={f} value={f} />
              ))}
            </datalist>
            {googleAllowed ? (
              <p className="hint">
                Any family from fonts.google.com. Loading one downloads it from Google's servers.
                Preferences (File menu) can turn Google Fonts off.
              </p>
            ) : (
              <p className="hint warn">
                Google Fonts are turned off in Preferences (File menu). Turn them on to load this
                font, or choose another kind of font above.
              </p>
            )}
          </>
        )}
        {fontSource === 'upload' && !projectFont && (
          <>
            <div className="font-name-row">
              <input
                ref={fontFileInput}
                type="file"
                accept={FONT_FILE_ACCEPT}
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (!file) return
                  setFontError(null)
                  setProjectFontName(null)
                  loadFontFile(file)
                    .then((family) => {
                      setUploadedFont({ fileName: file.name, family })
                      setUploadedFile(file)
                    })
                    .catch((err) =>
                      setFontError(err instanceof Error ? err.message : 'Font failed to load'),
                    )
                }}
              />
              <span className="font-file-name">
                {uploadedFont ? uploadedFont.fileName : 'TTF, OTF, WOFF or WOFF2'}
              </span>
              <button type="button" className="btn ghost" onClick={() => fontFileInput.current?.click()}>
                {uploadedFont ? 'Change…' : 'Choose file…'}
              </button>
            </div>
            {uploadedFile && (
              <button
                type="button"
                className="btn ghost"
                title="Put this font file in the project, to use it again after reopening"
                onClick={() => void saveToProject([uploadedFile])}
              >
                Save to project
              </button>
            )}
            {initial?.fontSource === 'upload' && !uploadedFont && (
              <p className="hint warn">
                The font “{initial.fontName}” isn't saved in the project: choose its file again to
                redraw this text.
              </p>
            )}
          </>
        )}
        <details className="project-fonts">
          <summary>Project fonts ({projectFonts.length})</summary>
          {projectFonts.length > 0 && (
            <ul>
              {projectFonts.map((f) => (
                <li key={f.name}>
                  <span className="font-file-name">{f.name}</span>
                  <button
                    type="button"
                    className="btn ghost"
                    aria-label={`Remove ${f.name}`}
                    onClick={() => removeFont(f.name)}
                    onBlur={() => setRemoving(null)}
                  >
                    {removing === f.name ? 'Used by stickers: remove?' : 'Remove'}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <input
            ref={projectFontInput}
            type="file"
            accept={FONT_FILE_ACCEPT}
            aria-label="Add project fonts"
            multiple
            hidden
            onChange={(e) => {
              const files = [...(e.target.files ?? [])]
              e.target.value = ''
              void saveToProject(files)
            }}
          />
          <button type="button" className="btn ghost" onClick={() => projectFontInput.current?.click()}>
            Add fonts…
          </button>
          <p className="hint">Saved in the project file, so anyone you send it to gets them too.</p>
        </details>
        {fontError && <p className="hint warn">{fontError}</p>}
      </div>
      {fontCss && (
        <div
          className="text-sticker-preview"
          // On the object's color, so it reads as it will on the model, whatever the theme.
          style={{
            fontFamily: fontCss,
            fontWeight: textBold ? 700 : 400,
            color: filament?.color ?? textColor,
            background: objectFilament?.color,
            textAlign: align,
            letterSpacing: `${letterSpacing / 100}em`,
            // Half the stroke is hidden under the letters, as it is drawn.
            ...(outlineOn
              ? { WebkitTextStroke: `${(outlineWidth * 2) / 100}em ${outlineColor}`, paintOrder: 'stroke fill' }
              : {}),
          }}
        >
          {textValue.trim() || 'Spoolmark'}
        </div>
      )}
      <div className="text-color">
        <div className="text-color-match">
          <label className="inline-label">
            Color
            <input
              type="color"
              value={textColor}
              onChange={(e) => {
                setTextColor(e.target.value.toUpperCase())
                setFilamentId(null)
              }}
            />
          </label>
          {!filament && (
            <span className="text-color-result">
              Prints as <img src={printsAs} alt="Closest filament mix" />
            </span>
          )}
        </div>
        <div className="sticker-color-chips" role="group" aria-label="Print the text in">
          <button
            type="button"
            className={`chip ${filament ? '' : 'on'}`}
            aria-pressed={!filament}
            title="Mix your filaments to come close to the color above"
            onClick={() => setFilamentId(null)}
          >
            Match color
          </button>
          {store.filaments.map((f) => {
            const isBase = f.id === store.baseFilamentId
            return (
              <button
                key={f.id}
                type="button"
                className={`chip ${filament?.id === f.id ? 'on' : ''}`}
                aria-pressed={filament?.id === f.id}
                disabled={isBase}
                title={
                  isBase
                    ? "The model's own filament: the text would print nothing"
                    : `Print the text in ${f.name}`
                }
                onClick={() => setFilamentId(f.id)}
              >
                <span className="swatch static mini" style={{ background: f.color }} aria-hidden />
                {f.name}
              </button>
            )
          })}
        </div>
      </div>
      <div className="row">
        <button
          type="button"
          className={`chip ${textBold ? 'on' : ''}`}
          aria-pressed={textBold}
          onClick={() => setTextBold((v) => !v)}
        >
          Bold
        </button>
        {!onCancel && submitButton}
      </div>
      <div className="row-wrap" role="group" aria-label="Align lines">
        <span>Align</span>
        {(['left', 'center', 'right'] as const).map((a) => (
          <button
            key={a}
            type="button"
            className={`chip ${align === a ? 'on' : ''}`}
            aria-pressed={align === a}
            title="How lines line up when the text has more than one"
            onClick={() => setAlign(a)}
          >
            {a === 'left' ? 'Left' : a === 'center' ? 'Center' : 'Right'}
          </button>
        ))}
      </div>
      <SliderField
        label="Letter spacing (%)"
        value={letterSpacing}
        min={LETTER_SPACING_MIN}
        max={LETTER_SPACING_MAX}
        step={1}
        onChange={setLetterSpacing}
      />
      <div className="row-wrap">
        <button
          type="button"
          className={`chip ${outlineOn ? 'on' : ''}`}
          aria-pressed={outlineOn}
          onClick={() => setOutlineOn((v) => !v)}
        >
          Outline
        </button>
        {outlineOn && (
          <input
            type="color"
            aria-label="Outline color"
            value={outlineColor}
            onChange={(e) => setOutlineColor(e.target.value.toUpperCase())}
          />
        )}
      </div>
      {outlineOn && (
        <SliderField
          label="Outline width (%)"
          value={outlineWidth}
          min={OUTLINE_MIN}
          max={OUTLINE_MAX}
          step={1}
          onChange={setOutlineWidth}
        />
      )}
      {onCancel && (
        <div className="colour-pick-actions">
          <button type="button" className="btn ghost" onClick={onCancel}>
            Cancel
          </button>
          {submitButton}
        </div>
      )}
    </div>
  )
}
