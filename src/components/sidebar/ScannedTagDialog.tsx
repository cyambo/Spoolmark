import { useEffect, useRef, useState } from 'react'
import { findMyFilament, type MyFilament } from '../../lib/myFilaments'
import type { ScannedSpool } from '../../lib/spoolTags'
import type { Filament } from '../../types'
import { parseTd } from './filamentActions'
import { onDialogClosed } from '../onDialogClosed'

const optionalText = (s: string) => (s.trim() ? s.trim() : undefined)
/** "an OpenSpool tag", "a Bambu Lab tag", "a TigerTag". */
function tagLabel(format: ScannedSpool['format']): string {
  const label = format.startsWith('TigerTag') ? format : `${format} tag`
  return `${/^[AEIOU]/.test(label) ? 'an' : 'a'} ${label}`
}

/** A key per scan, so each scan's form starts from what that tag says. */
const scanKeys = new WeakMap<ScannedSpool, number>()
let nextScanKey = 1
function scanKey(scanned: ScannedSpool): number {
  let key = scanKeys.get(scanned)
  if (key === undefined) {
    key = nextScanKey++
    scanKeys.set(scanned, key)
  }
  return key
}

type FormProps = {
  scanned: ScannedSpool
  myFilaments: readonly MyFilament[]
  materialListId?: string
  /** Only save to My filaments: nothing is added to the project. */
  libraryOnly?: boolean
  /** Add the filament to the project, and save it to My filaments when ticked. */
  onAdd: (filament: Omit<Filament, 'id'>, saveToMine: boolean) => void
  onClose: () => void
}

/**
 * What a scanned spool tag says, filled in for the user to check and change
 * before it is added (most tags carry no TD, and the name is made up from
 * the tag, so the user knows best). Save to My filaments starts ticked: a
 * tagged spool is one of the user's own.
 */
export function ScannedTagDialog({
  scanned,
  ...form
}: Omit<FormProps, 'scanned'> & { scanned: ScannedSpool | null }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (scanned && !d.open) d.showModal()
    else if (!scanned && d.open) d.close()
  }, [scanned])

  return (
    <dialog
      ref={ref}
      className="import-dialog"
      aria-labelledby="scanned-tag-title"
      onClose={onDialogClosed(form.onClose)}
      onClick={(e) => {
        if (e.target === e.currentTarget) form.onClose()
      }}
    >
      {scanned ? <ScannedTagForm key={scanKey(scanned)} scanned={scanned} {...form} /> : null}
    </dialog>
  )
}

function ScannedTagForm({ scanned, myFilaments, materialListId, libraryOnly, onAdd, onClose }: FormProps) {
  const f = scanned.filament
  const [name, setName] = useState(f.name)
  const [material, setMaterial] = useState(f.material ?? '')
  const [brand, setBrand] = useState(f.brand ?? '')
  const [color, setColor] = useState(f.color)
  const [td, setTd] = useState(f.td != null ? String(f.td) : '')
  const [saveToMine, setSaveToMine] = useState(true)

  const trimmed = name.trim()
  const replaces = trimmed ? findMyFilament(myFilaments, { name: trimmed }) : undefined

  const save = () => {
    if (!trimmed) return
    const filament: Omit<Filament, 'id'> = {
      ...scanned.filament,
      name: trimmed,
      color: color.toUpperCase(),
      material: optionalText(material),
      brand: optionalText(brand),
      td: parseTd(td),
    }
    if (filament.material === undefined) delete filament.material
    if (filament.brand === undefined) delete filament.brand
    if (filament.td === undefined) delete filament.td
    onAdd(filament, saveToMine)
  }

  return (
    <form
      method="dialog"
      className="import-dialog-body"
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
    >
      <h2 id="scanned-tag-title">Scanned filament</h2>
      <p className="meta">From {tagLabel(scanned.format)}</p>
      <div className="import-dialog-swatch" style={{ background: color }} />
      <label className="import-dialog-name">
        <span className="meta">Name</span>
        <input
          type="text"
          value={name}
          autoFocus
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <div className="import-dialog-material">
        <label className="import-dialog-name">
          <span className="meta">Material</span>
          <input
            type="text"
            list={materialListId}
            placeholder="PLA"
            value={material}
            onChange={(e) => setMaterial(e.target.value)}
          />
        </label>
        <label className="import-dialog-name">
          <span className="meta">Brand</span>
          <input type="text" placeholder="Generic" value={brand} onChange={(e) => setBrand(e.target.value)} />
        </label>
      </div>
      <div className="import-dialog-material">
        <label className="import-dialog-name">
          <span className="meta">Color</span>
          <input
            type="color"
            aria-label="Color"
            value={color.toLowerCase()}
            onChange={(e) => setColor(e.target.value.toUpperCase())}
          />
        </label>
        <label className="import-dialog-name">
          <span className="meta">TD</span>
          <input
            type="text"
            inputMode="decimal"
            placeholder="estimated"
            value={td}
            onChange={(e) => setTd(e.target.value)}
          />
        </label>
      </div>
      {scanned.notes.map((note) => (
        <p key={note} className="hint">
          {note}
        </p>
      ))}
      {!libraryOnly && (
        <label className="inline-label filament-library-check">
          <input type="checkbox" checked={saveToMine} onChange={(e) => setSaveToMine(e.target.checked)} />
          Save to My filaments
        </label>
      )}
      {(saveToMine || libraryOnly) && replaces && <p className="hint warn">This replaces “{replaces.name}” in My filaments.</p>}
      <div className="mode-row">
        <button type="button" className="btn ghost" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className="btn primary" disabled={!trimmed}>
          {libraryOnly ? 'Save filament' : 'Add filament'}
        </button>
      </div>
    </form>
  )
}
