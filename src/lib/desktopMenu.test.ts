import assert from 'node:assert/strict'
import { accelerator, menuTemplate, type TemplateItem } from '../../desktop/menuTemplate.js'
import type { Menu } from '../components/MenuBar'
import { runMenuCommand, toDesktopMenus } from './desktopMenu'

const ran: string[] = []
const menus: Menu[] = [
  {
    id: 'file',
    label: 'File',
    items: [
      { kind: 'action', label: 'Preferences…', onSelect: () => ran.push('prefs') },
      { kind: 'action', label: 'Save project', disabled: true, onSelect: () => ran.push('save') },
    ],
  },
  {
    id: 'edit',
    label: 'Edit',
    items: [{ kind: 'action', label: 'Hide sticker', shortcut: 'H', onSelect: () => ran.push('hide') }],
  },
  {
    id: 'printer',
    label: 'Printer',
    items: [
      {
        kind: 'submenu',
        label: 'Slicer',
        items: [{ kind: 'check', label: 'Orca Slicer', checked: true, onSelect: () => ran.push('orca') }],
      },
    ],
  },
  { id: 'help', label: 'Help', items: [{ kind: 'link', label: 'Source code', href: 'https://x.test' }] },
]

const data = toDesktopMenus(menus)
assert.deepEqual(structuredClone(data), data, 'the menus can be sent to Electron')

runMenuCommand(menus, 'file:Save project', () => {})
runMenuCommand(menus, 'file:Nothing', () => {})
runMenuCommand(menus, 'edit:Hide sticker', () => {})
runMenuCommand(menus, 'help:Source code', (href) => ran.push(href))
runMenuCommand(menus, 'printer:Slicer:Orca Slicer', () => {})
assert.deepEqual(ran, ['hide', 'https://x.test', 'orca'])

assert.equal(accelerator('⇧⌘Z'), 'Shift+Command+Z')
assert.equal(accelerator('Ctrl+Y'), 'Control+Y')

const run = () => {}
const restore = () => {}
const find = (t: TemplateItem[], label: string) =>
  t.flatMap((m) => m.submenu ?? []).find((i) => i.label === label)

const win = menuTemplate(data, { mac: false, dev: false, run, restore })
assert.equal(find(win, 'Hide sticker')?.registerAccelerator, false, 'shown, never taken from the page')
assert.equal(find(win, 'Save project')?.enabled, false)
assert.deepEqual(win.map((m) => m.label), ['&File', '&Edit', '&Printer', '&Help'], 'Alt and the letter')
assert.equal(find(win, 'Slicer')?.submenu?.[0].checked, true)

const mac = menuTemplate(data, { mac: true, dev: false, run, restore })
assert.equal(mac[1].label, 'File')
assert.equal(find(mac, 'Hide sticker  (H)')?.accelerator, undefined, 'a bare key would eat typing')
assert.equal(mac[0].role, 'appMenu')
assert.ok(mac[0].submenu?.some((i) => i.label === 'Preferences…'))
assert.ok(!mac[1].submenu?.some((i) => i.label === 'Preferences…'))

// Electron ticks or unticks an item on its own when it is picked, so every pick
// of one rebuilds the menus from what the page shows.
const calls: string[] = []
const picked = menuTemplate(data, {
  mac: false,
  dev: false,
  run: (id) => calls.push(id),
  restore: () => calls.push('restore'),
})
find(picked, 'Slicer')?.submenu?.[0].click?.()
find(picked, 'Save project')?.click?.()
assert.deepEqual(calls, ['printer:Slicer:Orca Slicer', 'restore', 'file:Save project'])

console.log('desktopMenu tests passed')
