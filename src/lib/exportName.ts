import { cleanProjectName } from './projectName'

/**
 * A typed export file name without its extension, which the download button
 * adds. Falls back to `fallback` when there is nothing left to use.
 */
export function exportBaseName(typed: string, fallback: string): string {
  const name = cleanProjectName(typed.trim().replace(/\.(3mf|glb)$/i, ''))
  return name || fallback
}
