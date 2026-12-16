import { useEffect, useMemo, useRef, useState } from 'react'
import type * as THREE from 'three'
import type { AppStore } from '../../hooks/useAppStore'
import type { AutosaveState } from '../../hooks/useAutosave'
import { bedPlacement, MODEL_SCALE_MAX, MODEL_SCALE_MIN, scalePercent } from '../../lib/modelScale'
import { printerOverflow } from '../../lib/printerProfiles'
import { downloadProject } from '../../lib/projectArchive'
import { isSupportedModelFile, modelBaseName } from '../../lib/loadModelGeometry'
import { Panel, type OpenHelp } from './ui'

const AUTOSAVE_LABEL: Record<AutosaveState, string> = {
  restoring: 'Restoring your last session…',
  pending: 'Saving in this browser…',
  saved: 'Saved in this browser',
  failed: 'Autosave failed: use Save project to keep your work',
  paused: 'Example open: not saved in this browser',
}

export function ModelPanel({
  store,
  autosave,
  geometry,
  onHelp,
  onOpenExamples,
}: {
  store: AppStore
  /** Whether the open project is saved in this browser. */
  autosave: AutosaveState
  /** The loaded model at its current scale, or null. */
  geometry: THREE.BufferGeometry | null
  onHelp: OpenHelp
  onOpenExamples: () => void
}) {
  const modelInput = useRef<HTMLInputElement>(null)
  const projectInput = useRef<HTMLInputElement>(null)
  const replaceDialog = useRef<HTMLDialogElement>(null)
  const pending = store.pendingModelName
  useEffect(() => {
    const d = replaceDialog.current
    if (!d) return
    if (pending && !d.open) d.showModal()
    else if (!pending && d.open) d.close()
  }, [pending])
  const count = store.stickers.length

  const onModel = (file: File | undefined) => {
    if (!file) return
    if (!isSupportedModelFile(file)) {
      store.setStatus('Please choose an .stl, .obj or .3mf file')
      return
    }
    void store.loadModel(file)
  }

  const saveProject = () => {
    const project = store.buildProject()
    const base = modelBaseName(store.modelName, 'project')
    downloadProject(project, `${base}-stickers`)
    store.setStatus('Project saved (.spoolmark)')
  }

  return (
    <Panel title="Model" help="start" onHelp={onHelp}>
      <input
        ref={modelInput}
        type="file"
        accept=".stl,.obj,.3mf,model/stl,model/obj,model/3mf,text/plain"
        hidden
        onChange={(e) => {
          onModel(e.target.files?.[0])
          // Clear so choosing the same file again still fires onChange.
          e.target.value = ''
        }}
      />
      <input
        ref={projectInput}
        type="file"
        accept=".spoolmark,.json,.spoolmark.json,application/json,application/vnd.spoolmark+zip"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (!file) return
          void store.loadProject(file).catch((err) =>
            store.setStatus(err instanceof Error ? err.message : 'Could not load project'),
          )
          e.target.value = ''
        }}
      />
      <button type="button" className="btn primary" onClick={() => modelInput.current?.click()}>
        Upload STL / OBJ / 3MF
      </button>
      <button type="button" className="btn ghost" onClick={onOpenExamples} aria-haspopup="dialog">
        Examples…
      </button>
      {store.modelName && <p className="meta">{store.modelName}</p>}
      {geometry && <ModelSize store={store} geometry={geometry} />}
      <div className="mode-row">
        <button type="button" className="btn ghost" onClick={() => store.resetView()}>
          Reset view
        </button>
        <button
          type="button"
          className="btn ghost"
          onClick={saveProject}
          disabled={!store.modelUrl && !store.stickers.length}
        >
          Save project
        </button>
        <button type="button" className="btn ghost" onClick={() => projectInput.current?.click()}>
          Open…
        </button>
      </div>
      {(store.modelUrl || store.stickers.length > 0) && (
        <p
          className={`meta autosave-state${autosave === 'failed' ? ' warn' : ''}`}
          role="status"
          title="Spoolmark keeps the open project in this browser and reopens it next time. Use Save project for a file you can move or share."
        >
          {AUTOSAVE_LABEL[autosave]}
        </p>
      )}
      <p className="hint">
        Drag to turn the model, scroll to zoom, right-drag to pan. Press <kbd>?</kbd> for help and keyboard shortcuts.
      </p>

      <dialog
        ref={replaceDialog}
        className="import-dialog"
        aria-labelledby="replace-model-title"
        onClose={() => store.cancelModelReplace()}
        onClick={(e) => {
          if (e.target === e.currentTarget) store.cancelModelReplace()
        }}
      >
        {pending ? (
          <form
            method="dialog"
            className="import-dialog-body"
            onSubmit={(e) => {
              e.preventDefault()
              store.confirmModelReplace()
            }}
          >
            <h2 id="replace-model-title">Replace model?</h2>
            <p>
              Opening <strong>{pending}</strong> removes the {count} sticker
              {count === 1 ? '' : 's'} on {store.modelName ?? 'the current model'}, locked ones
              included. This can't be undone.
            </p>
            <p className="meta">To keep them, cancel and use Save project first.</p>
            <div className="dialog-actions">
              <button
                type="button"
                className="btn ghost"
                autoFocus
                onClick={() => store.cancelModelReplace()}
              >
                Cancel
              </button>
              <button type="submit" className="btn primary">
                Replace model
              </button>
            </div>
          </form>
        ) : null}
      </dialog>
    </Panel>
  )
}

/**
 * Field that applies only on Enter or leaving it, so typing "150" doesn't
 * resize the model to 1 and then 15 on the way (each resize rebuilds every
 * sticker).
 */
function CommitNumber({
  id,
  value,
  label,
  onCommit,
}: {
  id?: string
  value: number
  label: string
  onCommit: (v: number) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    if (draft == null) return
    const v = Number(draft.trim().replace(',', '.'))
    setDraft(null)
    if (draft.trim() !== '' && Number.isFinite(v) && v > 0 && v !== value) onCommit(v)
  }
  return (
    <input
      id={id}
      className="num-input"
      type="number"
      inputMode="decimal"
      aria-label={label}
      title={label}
      min={0}
      step="any"
      value={draft ?? String(value)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          commit()
        } else if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          setDraft(null)
        }
      }}
    />
  )
}

const round1 = (n: number) => Math.round(n * 10) / 10
const AXES = ['Width', 'Depth', 'Height'] as const

/**
 * Model size as it prints (in its print orientation) and its scale. Changing
 * any one resizes the whole model evenly; stickers move and resize with it.
 */
function ModelSize({ store, geometry }: { store: AppStore; geometry: THREE.BufferGeometry }) {
  const place = useMemo(() => bedPlacement(geometry, store.printUp), [geometry, store.printUp])
  const size = place.size
  const scale = store.modelScale
  const over = store.printer ? printerOverflow(store.printer, size) : []
  const setSize = (axis: number, mm: number) => {
    if (size[axis] > 0) store.setModelScale((scale * mm) / size[axis])
  }
  return (
    <div className="model-size" role="group" aria-label="Model size">
      <p className="hint">Size (mm) · width × depth × height as it prints</p>
      <div className="model-size-row">
        {AXES.map((name, i) => (
          <CommitNumber
            key={name}
            label={`${name} (mm)`}
            value={round1(size[i])}
            onCommit={(mm) => setSize(i, mm)}
          />
        ))}
      </div>
      <div className="model-scale-row">
        <label className="hint" htmlFor="model-scale">
          Scale (%)
        </label>
        <CommitNumber
          id="model-scale"
          label="Scale (%)"
          value={scalePercent(scale)}
          onCommit={(pct) =>
            store.setModelScale(
              Math.min(MODEL_SCALE_MAX, Math.max(MODEL_SCALE_MIN, pct / 100)),
            )
          }
        />
        <button
          type="button"
          className="btn ghost"
          disabled={scale === 1}
          onClick={() => store.setModelScale(1)}
          title="Back to the size in the file"
        >
          100 %
        </button>
      </div>
      {over.length > 0 && store.printer && (
        <p className="hint warn">
          Bigger than the {store.printer.label}'s build volume:{' '}
          {over.map((o) => `${o.axis} ${round1(o.model)} > ${round1(o.max)} mm`).join(', ')}
        </p>
      )}
    </div>
  )
}
