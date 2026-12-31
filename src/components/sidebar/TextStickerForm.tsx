import { useEffect, useMemo, useRef, useState, type InputHTMLAttributes } from 'react'
import { useGoogleFontsAllowed } from '../../hooks/usePreferences'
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
 * edit a placed one (it is redrawn from what is set here).
 */
export function TextStickerForm({
  initial,
  submitLabel,
  disabled,
  onSubmit,
}: {
  /** A placed sticker's text, to edit it; missing for a new sticker. */
  initial?: StickerText
  submitLabel: string
  disabled?: boolean
  /** The text and the CSS font-family to draw it with (the font is loaded). */
  onSubmit: (text: StickerText, fontCss: string) => void | Promise<void>
}) {
  const [textValue, setTextValue] = useState(initial?.text ?? '')
  const [textColor, setTextColor] = useState(initial?.color ?? '#1A1A1A')
  const [textBold, setTextBold] = useState(initial?.bold ?? true)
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
          : (uploadedFont?.family ?? '')

  const submit = async () => {
    const css = fontSource === 'google' ? await fetchGoogleFont() : fontCss
    if (!css || !fontName) return
    setBusy(true)
    try {
      await onSubmit(
        { text: textValue, color: textColor, bold: textBold, fontSource, fontName },
        css,
      )
    } finally {
      setBusy(false)
    }
  }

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
      <label>
        Font
        <select
          className="select-input"
          value={fontSource}
          onChange={(e) => {
            setFontSource(e.target.value as TextFontSource)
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
      {fontSource === 'upload' && (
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
                loadFontFile(file)
                  .then((family) => setUploadedFont({ fileName: file.name, family }))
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
          {initial?.fontSource === 'upload' && !uploadedFont && (
            <p className="hint warn">
              Font files aren't saved with the project: choose “{initial.fontName}” again to redraw
              this text.
            </p>
          )}
        </>
      )}
      {fontError && <p className="hint warn">{fontError}</p>}
      {fontCss && (
        <div
          className="text-sticker-preview"
          style={{ fontFamily: fontCss, fontWeight: textBold ? 700 : 400, color: textColor }}
        >
          {textValue.trim() || 'Spoolmark'}
        </div>
      )}
      <div className="row">
        <label className="inline-label">
          Color
          <input
            type="color"
            value={textColor}
            onChange={(e) => setTextColor(e.target.value.toUpperCase())}
          />
        </label>
        <button
          type="button"
          className={`chip ${textBold ? 'on' : ''}`}
          aria-pressed={textBold}
          onClick={() => setTextBold((v) => !v)}
        >
          Bold
        </button>
        <button
          type="button"
          className="btn"
          disabled={
            disabled ||
            busy ||
            !textValue.trim() ||
            googleLoading ||
            (fontSource === 'system' && !systemFontFamily) ||
            (fontSource === 'upload' && !uploadedFont)
          }
          onClick={() => void submit()}
        >
          {submitLabel}
        </button>
      </div>
    </div>
  )
}
