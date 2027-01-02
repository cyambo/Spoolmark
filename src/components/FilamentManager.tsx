import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import type { AppStore } from '../hooks/useAppStore'
import { FILAMENT_FILE_ACCEPT } from '../lib/filamentLibrary'
import { MAX_FILAMENTS } from '../lib/limits'
import { findLoadedFilament, type MyFilament } from '../lib/myFilaments'
import { MATERIAL_SUGGESTIONS } from '../lib/slicerFilament'
import {
  editSpool,
  filterSpools,
  setSpoolField,
  sortSpools,
  spoolValues,
  type SpoolPatch,
  type SpoolShow,
  type SpoolSort,
} from '../lib/spoolLibrary'
import { isWebSerialSupported } from '../lib/td1s'
import type { Filament } from '../types'
import { FilamentLibraryPicker } from './FilamentLibraryPicker'
import { parseTd, type Td1Scan } from './sidebar/filamentActions'
import { ImportClashDialog } from './sidebar/ImportClashDialog'
import { useMyFilamentFiles } from './sidebar/myFilamentFiles'
import type { TagScan } from './sidebar/tagScanActions'
import type { OpenHelp } from './sidebar/ui'

const MATERIAL_LIST_ID = 'manager-material-suggestions'

/**
 * A table cell's text field. The edit is made on Enter or on leaving the
 * field, not per keystroke, so the project question comes once; Esc undoes it.
 */
function Cell({
  label,
  value,
  onCommit,
  ...input
}: {
  label: string
  value: string
  onCommit: (text: string) => void
  list?: string
  placeholder?: string
  inputMode?: 'decimal'
  className?: string
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const canceled = useRef(false)
  return (
    <input
      {...input}
      aria-label={label}
      value={draft ?? value}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (!canceled.current && draft !== null && draft !== value) onCommit(draft)
        canceled.current = false
        setDraft(null)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          // Or the same key press would answer a question the edit opens.
          e.preventDefault()
          e.currentTarget.blur()
        }
        if (e.key === 'Escape') {
          e.preventDefault()
          canceled.current = true
          e.currentTarget.blur()
        }
      }}
    />
  )
}

/** A color well that reports the picked color once the picker is done. */
function ColorCell({ label, value, onCommit }: { label: string; value: string; onCommit: (c: string) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  const commit = useEffectEvent((color: string) => onCommit(color))
  useEffect(() => {
    const input = ref.current
    if (!input) return
    // React's onChange fires all through a drag; the DOM "change" fires once.
    const onChange = () => commit(input.value.toUpperCase())
    input.addEventListener('change', onChange)
    return () => input.removeEventListener('change', onChange)
  }, [value])
  return <input key={value} ref={ref} type="color" aria-label={label} defaultValue={value.toLowerCase()} />
}

const COLUMNS: { key: SpoolSort; label: string }[] = [
  { key: 'color', label: 'Color' },
  { key: 'name', label: 'Name' },
  { key: 'brand', label: 'Brand' },
  { key: 'material', label: 'Material' },
  { key: 'td', label: 'TD' },
]

const EMPTY_ADD = { name: '', color: '#C45C26', brand: '', material: '', td: '' }

/**
 * My filaments as a window over the 3D view: a table of the saved spools to
 * filter, sort and edit, actions on several at once, and every way to add one.
 */
export function FilamentManager({
  store,
  td1,
  tags,
  onClose,
  onHelp,
}: {
  store: AppStore
  td1: Td1Scan
  tags: TagScan
  onClose: () => void
  onHelp: OpenHelp
}) {
  const spools = store.myFilaments
  // Open for an empty list, then left as the user has it.
  const [addOpen, setAddOpen] = useState(() => spools.length === 0)
  const [query, setQuery] = useState('')
  const [brand, setBrand] = useState('')
  const [material, setMaterial] = useState('')
  const [show, setShow] = useState<SpoolShow>('all')
  const [sort, setSort] = useState<{ key: SpoolSort; descending: boolean }>({ key: 'added', descending: false })
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [bulkBrand, setBulkBrand] = useState('')
  const [bulkMaterial, setBulkMaterial] = useState('')
  const [add, setAdd] = useState(EMPTY_ADD)
  /** The add form holds a TD-1 reading. */
  const [fromTd1, setFromTd1] = useState(false)
  const files = useMyFilamentFiles(store)
  const fileRef = useRef<HTMLInputElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const serialOk = isWebSerialSupported()
  const scanning = td1.scanning || tags.scanning

  useEffect(() => searchRef.current?.focus(), [])
  const onEscape = useEffectEvent((e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return
    if (document.querySelector('dialog[open], [role="menu"]')) return
    onClose()
  })
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onEscape(e)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])

  const brands = useMemo(() => spoolValues(spools, 'brand'), [spools])
  const materials = useMemo(() => spoolValues(spools, 'material'), [spools])
  // A brand or material that no spool has any more stops filtering.
  const activeBrand = brands.includes(brand) ? brand : ''
  const activeMaterial = materials.includes(material) ? material : ''
  const shown = sortSpools(
    filterSpools(spools, store.filaments, { query, brand: activeBrand, material: activeMaterial, show }),
    sort.key,
    sort.descending,
  )
  // Actions only reach the ticked spools that are on screen.
  const selected = shown.filter((f) => picked.has(f.id))
  const selectedIds = new Set(selected.map((f) => f.id))
  const allPicked = shown.length > 0 && selected.length === shown.length
  const loadable = selected.filter((f) => !findLoadedFilament(store.filaments, f))
  const room = MAX_FILAMENTS - store.filaments.length
  const count = (n: number) => `${n} ${n === 1 ? 'filament' : 'filaments'}`

  const edit = (entry: MyFilament, patch: SpoolPatch) => {
    const result = editSpool(spools, entry.id, patch)
    if ('error' in result) store.setStatus(result.error)
    else store.changeMyFilaments(result.list)
  }

  const addToProject = (entries: readonly MyFilament[]) => {
    const fit = entries.slice(0, Math.max(0, room))
    if (!fit.length) {
      store.setStatus(`Maximum ${MAX_FILAMENTS} filaments`)
      return
    }
    store.addFilaments(fit.map(({ id: _id, ...fields }) => fields))
    store.setStatus(
      fit.length < entries.length
        ? `Added ${fit.length} of ${count(entries.length)}: a project holds ${MAX_FILAMENTS}`
        : `Added ${fit.length === 1 ? fit[0]!.name : count(fit.length)} to this project`,
    )
  }

  const remove = (entries: readonly MyFilament[]) => {
    const what = entries.length === 1 ? `"${entries[0]!.name}"` : count(entries.length)
    if (!window.confirm(`Remove ${what} from My filaments?`)) return
    const gone = new Set(entries.map((f) => f.id))
    store.changeMyFilaments(spools.filter((f) => !gone.has(f.id)))
    store.setStatus(`Removed ${what} from My filaments`)
  }

  /** Save a new spool; a name already saved with other details is kept as "Name (2)". */
  const save = (filament: Omit<Filament, 'id'>) => {
    const { imported } = store.importMyFilaments([{ ...filament, id: '' }])
    store.setStatus(imported ? `Saved ${filament.name} to My filaments` : 'My filaments is full')
  }

  const saveTyped = () => {
    const name = add.name.trim()
    if (!name) return
    save({
      name,
      color: add.color.toUpperCase(),
      source: fromTd1 ? 'td1s' : 'manual',
      ...(parseTd(add.td) != null ? { td: parseTd(add.td) } : {}),
      ...(add.brand.trim() ? { brand: add.brand.trim() } : {}),
      ...(add.material.trim() ? { material: add.material.trim() } : {}),
    })
    setAdd(EMPTY_ADD)
    setFromTd1(false)
  }

  const scanTd1 = () =>
    td1.scan({
      name: add.name,
      fallbackColor: add.color,
      onRead: (f) => {
        setAdd((a) => ({ ...a, name: f.name, color: f.color, td: String(f.td) }))
        setFromTd1(true)
      },
    })

  return (
    <main className="filament-manager" aria-labelledby="filament-manager-title">
      <header className="filament-manager-head">
        <h2 id="filament-manager-title">My filaments</h2>
        <span className="meta">{spools.length} saved in this browser</span>
        <button type="button" className="btn ghost" onClick={() => onHelp('myfilaments')}>
          Help
        </button>
        <button type="button" className="btn secondary" onClick={onClose}>
          Back to model
        </button>
      </header>

      <div className="filament-manager-body">
        <details className="filament-manager-add" open={addOpen} onToggle={(e) => setAddOpen(e.currentTarget.open)}>
          <summary>Add filaments</summary>
          <form
            className="filament-manager-form"
            onSubmit={(e) => {
              e.preventDefault()
              saveTyped()
            }}
          >
            <input type="color" aria-label="New color" value={add.color.toLowerCase()} onChange={(e) => setAdd({ ...add, color: e.target.value })} />
            <input type="text" aria-label="New name" placeholder="Name" value={add.name} onChange={(e) => setAdd({ ...add, name: e.target.value })} />
            <input type="text" aria-label="New brand" placeholder="Brand" value={add.brand} onChange={(e) => setAdd({ ...add, brand: e.target.value })} />
            <input type="text" aria-label="New material" placeholder="Material" list={MATERIAL_LIST_ID} value={add.material} onChange={(e) => setAdd({ ...add, material: e.target.value })} />
            <input type="text" aria-label="New TD" placeholder="TD" inputMode="decimal" value={add.td} onChange={(e) => setAdd({ ...add, td: e.target.value })} />
            <button type="submit" className="btn" disabled={!add.name.trim()}>
              Save
            </button>
          </form>
          <div className="mode-row">
            <button type="button" className="btn ghost" disabled={!serialOk || scanning} onClick={() => void scanTd1()}>
              {td1.scanning ? 'Listening for TD-1…' : 'Scan with TD-1 (USB)'}
            </button>
            <button type="button" className="btn ghost" disabled={!serialOk || scanning} onClick={() => void tags.scan({ libraryOnly: true })}>
              {tags.scanning ? 'Reading tag…' : 'Scan tag (USB)'}
            </button>
            {scanning && (
              <button type="button" className="btn ghost" onClick={td1.scanning ? td1.cancel : tags.cancel}>
                Cancel scan
              </button>
            )}
            <button
              type="button"
              className="btn ghost"
              onClick={() => fileRef.current?.click()}
              title="Add filaments from a Spoolmark or HueForge library, a Spoolman export, an OpenPrintTag file or a Flipper Zero NFC file"
            >
              Import…
            </button>
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                store.saveToMyFilaments(store.filaments)
                const n = store.filaments.filter((f) => f.name.trim()).length
                store.setStatus(`Saved ${count(n)} to My filaments`)
              }}
              title="Save every filament in this project to My filaments"
            >
              Save all from project
            </button>
            <input
              ref={fileRef}
              type="file"
              aria-label="Import into My filaments"
              accept={FILAMENT_FILE_ACCEPT}
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) files.importFile(file)
              }}
            />
          </div>
          <FilamentLibraryPicker
            addLabel="Save"
            addedIds={spools.map((f) => f.libraryId)}
            onAdd={save}
            onStatus={(message) => store.setStatus(message)}
          />
        </details>

        <div className="filament-manager-filters">
          <input ref={searchRef} type="search" placeholder="Search" aria-label="Search saved filaments" value={query} onChange={(e) => setQuery(e.target.value)} />
          <select className="select-input" aria-label="Brand filter" value={activeBrand} onChange={(e) => setBrand(e.target.value)}>
            <option value="">All brands</option>
            {brands.map((b) => (
              <option key={b}>{b}</option>
            ))}
          </select>
          <select className="select-input" aria-label="Material filter" value={activeMaterial} onChange={(e) => setMaterial(e.target.value)}>
            <option value="">All materials</option>
            {materials.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
          <select className="select-input" aria-label="Show" value={show} onChange={(e) => setShow(e.target.value as SpoolShow)}>
            <option value="all">All spools</option>
            <option value="no-td">No TD</option>
            <option value="duplicates">Possible duplicates</option>
            <option value="loaded">In this project</option>
          </select>
        </div>

        <div className="filament-manager-bulk" role="group" aria-label="Selected filaments">
          <span className="meta">{selected.length} selected</span>
          <button type="button" className="btn ghost" disabled={!loadable.length || room <= 0} onClick={() => addToProject(loadable)}>
            Add to project
          </button>
          {(['brand', 'material'] as const).map((field) => {
            const value = field === 'brand' ? bulkBrand : bulkMaterial
            const setValue = field === 'brand' ? setBulkBrand : setBulkMaterial
            const label = field === 'brand' ? 'Brand' : 'Material'
            return (
              <form
                key={field}
                onSubmit={(e) => {
                  e.preventDefault()
                  if (!selected.length) return
                  store.changeMyFilaments(setSpoolField(spools, selectedIds, field, value))
                  store.setStatus(`${value.trim() ? 'Set' : 'Cleared'} the ${field} of ${count(selected.length)}`)
                  setValue('')
                }}
              >
                <input type="text" aria-label={`${label} for selected`} placeholder={label} list={field === 'material' ? MATERIAL_LIST_ID : undefined} value={value} onChange={(e) => setValue(e.target.value)} />
                <button type="submit" className="btn ghost" disabled={!selected.length} title={`Empty clears the ${field}`}>
                  Set {field}
                </button>
              </form>
            )
          })}
          <button type="button" className="btn ghost" disabled={!selected.length} onClick={() => files.exportList(selected)}>
            Export selected…
          </button>
          <button type="button" className="btn ghost" disabled={!spools.length} onClick={() => files.exportList(spools)}>
            Export all…
          </button>
          <button
            type="button"
            className="btn ghost"
            disabled={!spools.length}
            onClick={() => files.exportHueForge(selected.length ? selected : spools)}
            title="Save the selected spools, or all of them, as a HueForge filament library"
          >
            Export for HueForge…
          </button>
          <button type="button" className="btn ghost danger" disabled={!selected.length} onClick={() => remove(selected)}>
            Remove
          </button>
        </div>

        <p className="meta" role="status">
          {store.status}
        </p>

        {shown.length === 0 ? (
          <p className="hint">
            {spools.length === 0 ? 'No saved filaments yet. Add one above.' : 'No saved filament matches.'}
          </p>
        ) : (
          <div className="filament-manager-scroll">
            <table className="filament-manager-table">
              <thead>
                <tr>
                  <th>
                    <input
                      type="checkbox"
                      aria-label="Select all shown"
                      checked={allPicked}
                      onChange={() => setPicked(new Set(allPicked ? [] : shown.map((f) => f.id)))}
                    />
                  </th>
                  {COLUMNS.map((c) => {
                    const on = sort.key === c.key
                    return (
                      <th key={c.key} aria-sort={on ? (sort.descending ? 'descending' : 'ascending') : 'none'}>
                        <button
                          type="button"
                          // A third click goes back to the order they were saved in.
                          onClick={() =>
                            setSort(
                              !on
                                ? { key: c.key, descending: false }
                                : !sort.descending
                                  ? { key: c.key, descending: true }
                                  : { key: 'added', descending: false },
                            )
                          }
                        >
                          {c.label}
                          {on ? (sort.descending ? ' ▼' : ' ▲') : ''}
                        </button>
                      </th>
                    )
                  })}
                  <th>Project</th>
                  <th>
                    <span className="visually-hidden">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((f) => (
                  <tr key={f.id} className={picked.has(f.id) ? 'picked' : undefined}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Select ${f.name}`}
                        checked={picked.has(f.id)}
                        onChange={(e) => {
                          const next = new Set(picked)
                          if (e.target.checked) next.add(f.id)
                          else next.delete(f.id)
                          setPicked(next)
                        }}
                      />
                    </td>
                    <td>
                      <ColorCell label={`Color of ${f.name}`} value={f.color} onCommit={(color) => edit(f, { color })} />
                    </td>
                    <td>
                      <Cell label={`Name of ${f.name}`} value={f.name} onCommit={(name) => edit(f, { name })} />
                    </td>
                    <td>
                      <Cell label={`Brand of ${f.name}`} value={f.brand ?? ''} onCommit={(b) => edit(f, { brand: b })} />
                    </td>
                    <td>
                      <Cell label={`Material of ${f.name}`} list={MATERIAL_LIST_ID} value={f.material ?? ''} onCommit={(m) => edit(f, { material: m })} />
                    </td>
                    <td>
                      <Cell
                        label={`TD of ${f.name}`}
                        className="td-input"
                        inputMode="decimal"
                        placeholder="est."
                        value={f.td != null ? `${f.tdApprox ? '~' : ''}${f.td}` : ''}
                        onCommit={(text) => {
                          const td = parseTd(text.replace('~', ''))
                          if (td != null || !text.trim()) edit(f, { td })
                          else store.setStatus('TD is a number of millimeters above 0')
                        }}
                      />
                    </td>
                    <td>
                      {findLoadedFilament(store.filaments, f) ? (
                        <span className="meta">In project</span>
                      ) : (
                        <button type="button" className="btn ghost" aria-label={`Add ${f.name} to this project`} disabled={room <= 0} onClick={() => addToProject([f])}>
                          Add
                        </button>
                      )}
                    </td>
                    <td className="filament-manager-row-actions">
                      <button
                        type="button"
                        className="btn ghost icon"
                        aria-label={`Export ${f.name} as an OpenPrintTag file`}
                        title="Export as an OpenPrintTag file (.bin), for an NFC tag on the spool"
                        onClick={() => files.exportTag(f)}
                      >
                        ⤓
                      </button>
                      <button type="button" className="btn ghost icon" aria-label={`Remove ${f.name} from My filaments`} title="Remove from My filaments" onClick={() => remove([f])}>
                        ×
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <datalist id={MATERIAL_LIST_ID}>
        {MATERIAL_SUGGESTIONS.map((m) => (
          <option key={m} value={m} />
        ))}
      </datalist>
      <ImportClashDialog {...files.clashDialog} />
    </main>
  )
}
