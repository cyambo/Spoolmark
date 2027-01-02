import { makeShareLink, shareBase } from '../lib/shareLink'
import type { AppStore } from '../hooks/useAppStore'
import { clearAutosave } from '../lib/autosave'
import { isSupportedModelFile, modelBaseName } from '../lib/loadModelGeometry'
import { downloadProject, isProjectFileName } from '../lib/projectArchive'
import { clearRecentProjects, rememberProject } from '../lib/recentProjects'
import { clearSpoolmarkStorage } from '../lib/resetApp'
import { downloadBlob } from '../lib/download'
import { readSettings, serializeSettings, settingsFileName, SETTINGS_MIME } from '../lib/settingsBackup'

/**
 * Commands that both the sidebar and the menu bar run, kept in one place so
 * the two always do the same thing.
 */

/** Open a chosen model file, or say why it can't be opened. */
export function openModelFile(store: AppStore, file: File | undefined) {
  if (!file) return
  if (!isSupportedModelFile(file)) {
    store.setStatus('Please choose an .stl, .obj, .3mf, .glb or .ply file')
    return
  }
  void store.loadModel(file)
}

/**
 * Open a file that arrived without a picker (dropped, or handed over by the
 * desktop app). False when it is neither a model nor a project.
 */
export function openModelOrProject(store: AppStore, file: File): boolean {
  if (isSupportedModelFile(file)) void store.loadModel(file)
  else if (isProjectFileName(file.name)) store.openProjectFile(file)
  else return false
  return true
}

/** The name offered when a project is saved: its own, or one from the model. */
export function suggestedProjectName(store: AppStore): string {
  return store.projectName ?? `${modelBaseName(store.modelName, 'project')}-stickers`
}

/** Download the open project as `name`.spoolmark, which later saves keep using. */
export function saveProject(store: AppStore, name: string) {
  const file = downloadProject(store.buildProject(), name)
  store.setProjectName(name)
  void rememberProject(file.name, file)
  store.setStatus(`Project saved (${file.name})`)
}

/** Put a link that holds the project on the clipboard (File › Copy share link). */
export function copyShareLink(store: AppStore) {
  const failed = () => store.notify('Couldn’t copy a link: save the project as a file instead')
  try {
    const link = makeShareLink(shareBase(window.location), store.buildProject())
    if (!link) {
      store.notify('This project is too big for a link: save it as a file instead')
      return
    }
    const kb = Math.max(1, Math.round(link.url.length / 1000))
    // Called straight from the click: browsers only let a gesture write.
    navigator.clipboard.writeText(link.url).then(
      () =>
        store.notify(
          `Link copied (${kb} KB). It holds the project itself, so nothing is uploaded.` +
            (link.modelLeftOut
              ? ' The model is too big to go in it: send that file too, and have them open it after the link.'
              : ''),
        ),
      failed,
    )
  } catch {
    failed()
  }
}

export function canSaveProject(store: AppStore): boolean {
  return !!store.modelUrl || store.stickers.length > 0
}

/** Download this browser's settings as a backup file (File › Back up settings). */
export function backUpSettings(store: AppStore) {
  try {
    const savedAt = new Date()
    const json = serializeSettings(readSettings(localStorage), { spoolmarkVersion: __APP_VERSION__, savedAt })
    const name = settingsFileName(savedAt)
    downloadBlob(new Blob([json], { type: SETTINGS_MIME }), name)
    store.setStatus(`Settings backed up (${name})`)
  } catch (err) {
    store.notify(`Couldn't back up settings: ${err instanceof Error ? err.message : String(err)}`)
  }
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
  void Promise.allSettled([clearAutosave(), clearRecentProjects()])
    .finally(() => window.location.reload())
}

/** Ask to place an image as a sticker (Choose colors opens first), or say why not. */
export function addStickerImage(store: AppStore, file: File | undefined) {
  if (!file) return
  void store
    .beginPlaceImageFile(file)
    .catch((err) => store.notify(err instanceof Error ? err.message : 'Could not read image'))
}

export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/svg+xml,.svg'
export const MODEL_ACCEPT = '.stl,.obj,.3mf,.glb,.ply,model/stl,model/obj,model/3mf,model/gltf-binary,text/plain'
export const PROJECT_ACCEPT = '.spoolmark,application/vnd.spoolmark+zip'
