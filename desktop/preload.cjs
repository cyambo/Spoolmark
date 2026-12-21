// The only thing the page gets from Electron: a way to send its menus.
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('spoolmarkDesktop', {
  setMenus: (menus) => ipcRenderer.send('spoolmark:menus', menus),
})
