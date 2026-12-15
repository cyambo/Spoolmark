import { useEffect, useRef } from 'react'
import type { AppStore } from '../../hooks/useAppStore'
import { downloadProject } from '../../lib/projectArchive'
import { isSupportedModelFile, modelBaseName } from '../../lib/loadModelGeometry'
import { Panel, type OpenHelp } from './ui'

export function ModelPanel({
  store,
  onHelp,
  onOpenExamples,
}: {
  store: AppStore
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
