// Turns the menus the page sends (src/lib/desktopMenu.ts) into an Electron
// menu template. No Electron import, so it is tested in Node.

/** Electron's name for a shortcut label the web menus show, such as ⌘Z or Ctrl+Y. */
export function accelerator(label) {
  if (!label) return undefined
  if (label === 'Del') return 'Delete'
  if (label === '⌫') return 'Backspace'
  return label.replace('Ctrl+', 'Control+').replace('⇧', 'Shift+').replace('⌘', 'Command+')
}

/**
 * The page already handles every shortcut itself, so the menu only shows them.
 * Windows and Linux can do that directly. macOS can't, so there only ⌘ combos
 * are set (a bare H or ⌫ could eat typing; `toItem` writes those in the label
 * instead), and a key press the page didn't take is told apart from a click:
 * see `run`.
 */
function shortcutProps(label, mac) {
  const key = accelerator(label)
  if (!key || (mac && !key.includes('Command+'))) return {}
  return mac ? { accelerator: key } : { accelerator: key, registerAccelerator: false }
}

function toItem(item, mac, run, restore) {
  if (item.kind === 'separator') return { type: 'separator' }
  if (item.kind === 'heading') return { label: item.label, enabled: false }
  if (item.kind === 'submenu') {
    return { label: item.label, submenu: item.items.map((i) => toItem(i, mac, run, restore)) }
  }
  // macOS shows no key it wouldn't also take, so a bare one goes in the label.
  const bare = mac && item.shortcut && !accelerator(item.shortcut).includes('Command+')
  // Elsewhere than on a Mac a lone & marks a letter, and file names can hold one.
  const text = mac ? item.label : item.label.replaceAll('&', '&&')
  return {
    label: bare ? `${text}  (${item.shortcut})` : text,
    ...(item.title ? { toolTip: item.title } : {}),
    ...(item.kind === 'check' ? { type: 'checkbox', checked: item.checked } : {}),
    ...(item.kind === 'radio' ? { type: 'radio', checked: item.checked } : {}),
    ...(item.disabled ? { enabled: false } : {}),
    ...shortcutProps(item.shortcut, mac),
    click: (_item, _window, event) => {
      run(item.id, !!event?.triggeredByAccelerator)
      // Electron moves the tick itself, even when the pick changes nothing (it
      // was already picked, or a dialog is open). Put back what the page shows;
      // the page sends new menus if the pick did change something.
      if (item.kind === 'check' || item.kind === 'radio') restore()
    },
  }
}

/** Text editing the OS menu must offer: on a Mac, ⌘C and ⌘V work only through it. */
function clipboardItems(mac) {
  return ['cut', 'copy', 'paste', 'selectAll'].map((role) =>
    mac ? { role } : { role, registerAccelerator: false },
  )
}

/** Mark the letter that opens a menu with Alt on Windows and Linux (src/lib/shortcuts.ts). */
function accessKey({ id, label }) {
  const letter = { file: 'f', edit: 'e', view: 'v', stickers: 's', printer: 'p', filaments: 'l', help: 'h' }[id]
  const at = letter ? label.toLowerCase().indexOf(letter) : -1
  return at < 0 ? label : `${label.slice(0, at)}&${label.slice(at)}`
}

export function menuTemplate(menus, { mac, dev, run, restore }) {
  const preferences = menus
    .flatMap((m) => m.items)
    .find((i) => i.label === 'Preferences…')
  const template = menus.map((menu) => {
    let items = menu.items
    // Mac apps keep Preferences under the app's own menu.
    if (mac) items = items.filter((i) => i !== preferences)
    const submenu = items.map((i) => toItem(i, mac, run, restore))
    if (menu.id === 'file' && !mac) submenu.push({ type: 'separator' }, { role: 'quit' })
    if (menu.id === 'edit') submenu.push({ type: 'separator' }, ...clipboardItems(mac))
    if (menu.id === 'view') {
      submenu.push({ type: 'separator' }, { role: 'togglefullscreen' })
      if (dev) submenu.push({ role: 'toggleDevTools' })
    }
    return { label: mac ? menu.label : accessKey(menu), ...(menu.id === 'help' ? { role: 'help' } : {}), submenu }
  })
  if (mac) {
    template.unshift({
      role: 'appMenu',
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        ...(preferences ? [toItem(preferences, mac, run, restore)] : []),
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    })
    template.splice(template.length - 1, 0, { role: 'windowMenu' })
  }
  return template
}
