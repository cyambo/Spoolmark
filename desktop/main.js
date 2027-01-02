// The desktop app: a window on the built web app (../dist), with the app's own
// menus shown as the operating system's.
import { app, BrowserWindow, dialog, ipcMain, Menu, net, protocol, session, shell } from 'electron'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { menuTemplate } from './menuTemplate.js'
import { fileFromArgs } from './openFiles.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const DIST = app.isPackaged ? path.join(process.resourcesPath, 'dist') : path.join(here, '..', 'dist')
const ORIGIN = 'app://spoolmark'
// For development: point the window at `npm run dev` instead of the build.
const START = (!app.isPackaged && process.env.SPOOLMARK_URL) || `${ORIGIN}/`
const mac = process.platform === 'darwin'
// Installers take their icons from this file too (electron-builder's default).
const ICON = path.join(here, 'build', 'icon.png')

// A real origin of its own, so fetch, WASM, localStorage and IndexedDB work as
// they do on the website (a file:// page gets none of that reliably).
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
  },
])

const isOurs = (url) => url.startsWith(new URL(START).origin) || url.startsWith(`${ORIGIN}/`)
const openOutside = (url) => {
  if (/^https?:/.test(url)) void shell.openExternal(url)
}

function serveBuild() {
  protocol.handle('app', (request) => {
    const url = new URL(request.url)
    const file = path.join(DIST, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname))
    if (url.host !== 'spoolmark' || !file.startsWith(DIST + path.sep)) {
      return new Response('Not found', { status: 404 })
    }
    return net.fetch(pathToFileURL(file).toString())
  })
}

/** Web Serial (Scan tag and TD-1): Electron has no port chooser of its own. */
function allowSerial(ses) {
  ses.setPermissionCheckHandler((_wc, permission, origin) => permission !== 'serial' || isOurs(`${origin.replace(/\/$/, '')}/`))
  ses.setDevicePermissionHandler((details) => details.deviceType === 'serial' && isOurs(`${details.origin}/`))
  ses.on('select-serial-port', (event, ports, webContents, callback) => {
    event.preventDefault()
    const buttons = [...ports.map((p) => p.displayName || p.portName), 'Cancel']
    void dialog
      .showMessageBox(BrowserWindow.fromWebContents(webContents), {
        message: ports.length ? 'Choose a serial port' : 'No serial ports found',
        buttons,
        cancelId: buttons.length - 1,
      })
      .then(({ response }) => callback(ports[response]?.portId ?? ''))
  })
}

// A file the OS asked to open, held until the page asks for files.
let waitingFile = fileFromArgs(process.argv, process.cwd())
let filePage = null

async function sendWaitingFile() {
  if (!waitingFile || !filePage || filePage.isDestroyed()) return
  const file = waitingFile
  const page = filePage
  waitingFile = null
  try {
    const bytes = await readFile(file)
    page.send('spoolmark:file', { name: path.basename(file), bytes })
  } catch (error) {
    dialog.showErrorBox('Couldn’t open the file', error.message)
  }
}

/** Bring the window forward, making one if a Mac has none, and open the file. */
function showWindow(file) {
  if (file) waitingFile = file
  if (!app.isReady()) return
  const [win] = BrowserWindow.getAllWindows()
  if (!win) return createWindow()
  if (win.isMinimized()) win.restore()
  win.focus()
  void sendWaitingFile()
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    icon: ICON,
    webPreferences: { preload: path.join(here, 'preload.cjs') },
  })
  const wc = win.webContents
  // A page being reloaded isn't listening until it asks again.
  wc.on('did-start-navigation', (details) => {
    if (details.isMainFrame && !details.isSameDocument && filePage === wc) filePage = null
  })
  wc.setWindowOpenHandler(({ url }) => {
    // The bundled notices open in a plain window; web links in the browser.
    if (url.startsWith(`${ORIGIN}/`)) {
      return { action: 'allow', overrideBrowserWindowOptions: { webPreferences: { preload: undefined } } }
    }
    openOutside(url)
    return { action: 'deny' }
  })
  wc.on('will-navigate', (event, url) => {
    if (isOurs(url)) return
    event.preventDefault()
    openOutside(url)
  })
  // The page asks to be kept open while work is unsaved. A browser shows its
  // own question; Electron would just refuse to close.
  wc.on('will-prevent-unload', (event) => {
    const choice = dialog.showMessageBoxSync(win, {
      type: 'question',
      message: 'Leave without saving?',
      detail: 'Your latest changes may not be saved yet.',
      buttons: ['Stay', 'Leave'],
      defaultId: 0,
      cancelId: 0,
    })
    if (choice === 1) event.preventDefault()
  })
  void win.loadURL(START)
}

/** Build the OS menu from what the page shows. */
function showMenus(event, menus) {
  const wc = event.sender
  if (!isOurs(event.senderFrame?.url ?? '')) return
  const run = (id, fromKey) => {
    // The page saw the key first and didn't want it, so it is typing: only a
    // text box's own undo and redo are left to do (macOS only).
    if (fromKey) {
      if (id === 'edit:Undo') wc.undo()
      if (id === 'edit:Redo') wc.redo()
      return
    }
    // As a user gesture, so Open… may show the page's file picker.
    void wc.executeJavaScript(`window.spoolmarkMenuCommand?.(${JSON.stringify(id)})`, true)
  }
  const build = () =>
    Menu.setApplicationMenu(
      Menu.buildFromTemplate(menuTemplate(menus, { mac, dev: !app.isPackaged, run, restore: build })),
    )
  build()
}

/**
 * On Windows and Linux, Electron fetches spelling dictionaries from a Google
 * server as soon as the app opens, which the privacy policy rules out. With no
 * spellchecker language there is nothing to fetch; turning the spellchecker off
 * alone still downloads them. macOS spellchecks with the system's own, so this
 * does nothing there.
 */
function noDictionaryDownloads(ses) {
  ses.setSpellCheckerLanguages([])
}

function start() {
  void app.whenReady().then(() => {
    serveBuild()
    // Run from source on a Mac, the Dock would show Electron's icon.
    if (mac && !app.isPackaged) app.dock?.setIcon(ICON)
    allowSerial(session.defaultSession)
    noDictionaryDownloads(session.defaultSession)
    ipcMain.on('spoolmark:menus', showMenus)
    ipcMain.on('spoolmark:files-wanted', (event) => {
      if (!isOurs(event.senderFrame?.url ?? '')) return
      filePage = event.sender
      void sendWaitingFile()
    })
    createWindow()
    app.on('activate', () => {
      if (!BrowserWindow.getAllWindows().length) createWindow()
    })
  })
}

app.on('window-all-closed', () => {
  if (!mac) app.quit()
})

// One copy of the app: opening another file goes to the window already there.
if (app.requestSingleInstanceLock()) {
  app.on('second-instance', (_event, argv, cwd) => showWindow(fileFromArgs(argv, cwd)))
  // macOS names the file in an event, which can come before the app is ready.
  app.on('open-file', (event, file) => {
    event.preventDefault()
    showWindow(file)
  })
  start()
} else {
  app.quit()
}
