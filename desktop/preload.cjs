// All the page gets from Electron: a way to send its menus, and the files the
// operating system opens with the app.
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('spoolmarkDesktop', {
  setMenus: (menus) => ipcRenderer.send('spoolmark:menus', menus),
  onOpenFile: (open) => {
    ipcRenderer.removeAllListeners('spoolmark:file')
    ipcRenderer.on('spoolmark:file', (_event, file) => open(file.name, file.bytes))
    ipcRenderer.send('spoolmark:files-wanted')
  },
})
