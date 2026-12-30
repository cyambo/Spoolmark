/** Where a key press belongs, so app shortcuts stay out of the way. */

export function isTextEntry(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  return target.isContentEditable
}

/** An open dialog or modal panel owns the keyboard. */
export function isModalOpen(): boolean {
  return !!document.querySelector('dialog[open], [aria-modal="true"]')
}
