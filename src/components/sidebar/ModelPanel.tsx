import { useMemo, useRef } from 'react'
import type * as THREE from 'three'
import type { AppStore } from '../../hooks/useAppStore'
import type { AutosaveState } from '../../hooks/useAutosave'
import { bedPlacement, MODEL_SCALE_MAX, MODEL_SCALE_MIN, scalePercent } from '../../lib/modelScale'
import { printerOverflow } from '../../lib/printerProfiles'
import {
  canSaveProject,
  MODEL_ACCEPT,
  openModelFile,
  PROJECT_ACCEPT,
  saveProject,
} from '../appActions'
import { ConfirmDialog, Panel, StepperNumber, type OpenHelp } from './ui'

const AUTOSAVE_LABEL: Record<AutosaveState, string> = {
  restoring: 'Restoring your last session…',
  pending: 'Saving in this browser…',
  saved: 'Saved in this browser',
  failed: 'Autosave failed: use Save project to keep your work',
  paused: 'Example open: not saved in this browser',
  elsewhere: 'Open in another tab: use Save project to keep changes made here',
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
  const pending = store.pendingModelName
  const count = store.stickers.length
  const stickerCount = `${count} sticker${count === 1 ? '' : 's'}`


  return (
    <Panel title="Model" help="start" onHelp={onHelp}>
      <input
        ref={modelInput}
        type="file"
        accept={MODEL_ACCEPT}
        hidden
        onChange={(e) => {
          openModelFile(store, e.target.files?.[0])
          // Clear so choosing the same file again still fires onChange.
          e.target.value = ''
        }}
      />
      <input
        ref={projectInput}
        type="file"
        accept={PROJECT_ACCEPT}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (!file) return
          store.openProjectFile(file)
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
          onClick={() => saveProject(store)}
          disabled={!canSaveProject(store)}
        >
          Save project
        </button>
        <button type="button" className="btn ghost" onClick={() => projectInput.current?.click()}>
          Open…
        </button>
        <button
          type="button"
          className="btn ghost"
          onClick={() => store.requestNewProject()}
          disabled={!canSaveProject(store)}
          title="Start over with no model and no stickers. Filaments and printer setup stay."
        >
          New project
        </button>
      </div>
      {(store.modelUrl || store.stickers.length > 0) && (
        <p
          className={`meta autosave-state${autosave === 'failed' || autosave === 'elsewhere' ? ' warn' : ''}`}
          role="status"
          title="Spoolmark keeps the open project in this browser and reopens it next time. Use Save project for a file you can move or share."
        >
          {AUTOSAVE_LABEL[autosave]}
        </p>
      )}
      <p className="hint">
        Drag to turn the model, scroll to zoom, right-drag to pan. Press <kbd>?</kbd> for help and keyboard shortcuts.
      </p>

      <ConfirmDialog
        open={!!pending}
        title="Replace model?"
        confirmLabel="Replace model"
        onConfirm={() => store.confirmModelReplace()}
        onCancel={() => store.cancelModelReplace()}
      >
        <p>
          Opening <strong>{pending}</strong> removes the {stickerCount} on{' '}
          {store.modelName ?? 'the current model'}, locked ones included. This can't be undone.
        </p>
        <p className="meta">To keep them, cancel and use Save project first.</p>
      </ConfirmDialog>
      <ConfirmDialog
        open={!!store.pendingProjectName}
        title="Replace project?"
        confirmLabel="Replace project"
        onConfirm={() => store.confirmProjectReplace()}
        onCancel={() => store.cancelProjectReplace()}
      >
        <p>
          Opening <strong>{store.pendingProjectName}</strong> replaces{' '}
          {store.modelName ?? 'the current model'} and its {stickerCount}, locked ones included.
          This can't be undone.
        </p>
        <p className="meta">To keep them, cancel and use Save project first.</p>
      </ConfirmDialog>
      <ConfirmDialog
        open={store.newProjectAsked}
        title="Start a new project?"
        confirmLabel="New project"
        onConfirm={() => store.newProject()}
        onCancel={() => store.cancelNewProject()}
      >
        <p>
          This removes {store.modelName ? <strong>{store.modelName}</strong> : 'the model'}
          {count ? ` and its ${stickerCount}, locked ones included` : ''}. It can't be undone.
          Your filaments and printer setup stay.
        </p>
        <p className="meta">To keep this project, cancel and use Save project first.</p>
      </ConfirmDialog>
    </Panel>
  )
}

const round1 = (n: number) => Math.round(n * 10) / 10
const AXES = ['Width', 'Depth', 'Height'] as const
/**
 * The size sliders cover 10 %–1000 % of the size in the file, by ratio: the
 * full 1 %–10 000 % that typing allows would make each slider pixel a big jump.
 */
const SLIDER_SCALE_MIN = 0.1
const SLIDER_SCALE_MAX = 10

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
          <label key={name} className="width-height-field">
            <span>{name[0]}</span>
            <StepperNumber
              label={`${name} (mm)`}
              value={round1(size[i])}
              min={0.1}
              max={Infinity}
              slider={{
                // A flat model has no extent on one axis; the log slider needs a positive range.
                min: Math.max(size[i] / scale, 0.1) * SLIDER_SCALE_MIN,
                max: Math.max(size[i] / scale, 0.1) * SLIDER_SCALE_MAX,
                step: 0.1,
                log: true,
              }}
              applyOnCommit
              onChange={(mm) => setSize(i, mm)}
            />
          </label>
        ))}
      </div>
      <div className="model-scale-row">
        <label className="hint" htmlFor="model-scale">
          Scale (%)
        </label>
        <StepperNumber
          id="model-scale"
          label="Scale (%)"
          value={scalePercent(scale)}
          min={MODEL_SCALE_MIN * 100}
          max={MODEL_SCALE_MAX * 100}
          slider={{ min: SLIDER_SCALE_MIN * 100, max: SLIDER_SCALE_MAX * 100, step: 1, log: true }}
          applyOnCommit
          onChange={(pct) =>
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
          title="Back to 100 %, the size in the file"
        >
          Reset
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
