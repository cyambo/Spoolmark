import type { DesktopMenu } from '../src/lib/desktopMenu'

export function accelerator(label: string | undefined): string | undefined

export type TemplateItem = {
  label?: string
  role?: string
  type?: string
  enabled?: boolean
  checked?: boolean
  accelerator?: string
  registerAccelerator?: boolean
  toolTip?: string
  submenu?: TemplateItem[]
  click?: (item?: unknown, window?: unknown, event?: { triggeredByAccelerator?: boolean }) => void
}

export function menuTemplate(
  menus: DesktopMenu[],
  options: {
    mac: boolean
    dev: boolean
    run: (id: string, fromKey: boolean) => void
    /** Build the same menus again, undoing a tick Electron moved. */
    restore: () => void
  },
): TemplateItem[]
