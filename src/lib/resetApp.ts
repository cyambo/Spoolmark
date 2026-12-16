/**
 * Forget everything Spoolmark has saved in this browser (filaments, printers,
 * theme, panel layout, tour and welcome flags…). Every key Spoolmark writes
 * starts with "spoolmark", so only those are removed.
 */
export function clearSpoolmarkStorage(storage: Storage = localStorage): number {
  const keys: string[] = []
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i)
    if (k && k.toLowerCase().startsWith('spoolmark')) keys.push(k)
  }
  for (const k of keys) storage.removeItem(k)
  return keys.length
}
