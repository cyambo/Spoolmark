import type { AppStore } from '../hooks/useAppStore'
import { clearAutosave } from '../lib/autosave'
import { isSupportedModelFile, modelBaseName } from '../lib/loadModelGeometry'
import { downloadProject } from '../lib/projectArchive'
import { clearSpoolmarkStorage } from '../lib/resetApp'

/**
 * Commands that both the sidebar and the menu bar run, kept in one place so
 * the two always do the same thing.
 */

/** Open a chosen model file, or say why it can't be opened. */
export function openModelFile(store: AppStore, file: File | undefined) {
  if (!file) return
  if (!isSupportedModelFile(file)) {
    store.setStatus('Please choose an .stl, .obj or .3mf file')
    return
  }
  void store.loadModel(file)
}

/** Download the open project as a .spoolmark file. */
export function saveProject(store: AppStore) {
  const project = store.buildProject()
  const base = modelBaseName(store.modelName, 'project')
  downloadProject(project, `${base}-stickers`)
  store.setStatus('Project saved (.spoolmark)')
}

export function canSaveProject(store: AppStore): boolean {
  return !!store.modelUrl || store.stickers.length > 0
}

/** Ask, then forget everything saved in this browser and reload. */
export function resetSpoolmark() {
  if (
    !window.confirm(
      'Reset Spoolmark? This forgets your filaments, printers, theme and every other setting saved in this browser, and closes the current model and its autosave. This cannot be undone.',
    )
  )
    return
  clearSpoolmarkStorage()
  // The autosaved project too, or the reload would reopen it.
  void clearAutosave()
    .catch(() => undefined)
    .finally(() => window.location.reload())
}

export const MODEL_ACCEPT = '.stl,.obj,.3mf,model/stl,model/obj,model/3mf,text/plain'
export const PROJECT_ACCEPT =
  '.spoolmark,.json,.spoolmark.json,application/json,application/vnd.spoolmark+zip'
