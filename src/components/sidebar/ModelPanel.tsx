import { useRef } from 'react'
import type { AppStore } from '../../hooks/useAppStore'
import { downloadProjectJson } from '../../lib/projectFile'
import { isSupportedModelFile, modelBaseName } from '../../lib/loadModelGeometry'
import { Panel, type OpenHelp } from './ui'

export function ModelPanel({ store, onHelp }: { store: AppStore; onHelp: OpenHelp }) {
  const modelInput = useRef<HTMLInputElement>(null)
  const projectInput = useRef<HTMLInputElement>(null)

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
      <p className="hint">
        Drag to turn the model, scroll to zoom, right-drag to pan. Press <kbd>?</kbd> for help and keyboard shortcuts.
      </p>
    </Panel>
  )
}
