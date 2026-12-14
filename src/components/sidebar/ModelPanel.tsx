import { useEffect, useRef } from 'react'
import type { AppStore } from '../../hooks/useAppStore'
import type { AutosaveState } from '../../hooks/useAutosave'
import { downloadProjectJson } from '../../lib/projectFile'
import { isSupportedModelFile, modelBaseName } from '../../lib/loadModelGeometry'
import { Panel, type OpenHelp } from './ui'

const AUTOSAVE_LABEL: Record<AutosaveState, string> = {
  restoring: 'Restoring your last session…',
  pending: 'Saving in this browser…',
  saved: 'Saved in this browser',
  failed: "Autosave failed — use Save project to keep your work",
}

export function ModelPanel({
  store,
  autosave,
  onHelp,
}: {
  store: AppStore
  autosave: AutosaveState
  onHelp: OpenHelp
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
    downloadProjectJson(project, `${base}-stickers`)
    store.setStatus('Project saved (.spoolmark.json)')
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
        accept=".json,.spoolmark.json,application/json"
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
      {store.modelName && <p className="meta">{store.modelName}</p>}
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
        Drag to turn the model, scroll to zoom. Press <kbd>?</kbd> for help and keyboard shortcuts.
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
