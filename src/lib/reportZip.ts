/**
 * The zip Report a bug downloads for the user to drag into their GitHub issue:
 * a screenshot of the 3D view and, if they ask, the project. Nothing is sent;
 * a link to a new issue can't carry files, so they attach it themselves.
 */
import { zipSync, type Zippable } from 'fflate'

export const REPORT_ZIP_NAME = 'spoolmark-report.zip'

/** The largest file GitHub takes on an issue (25 MB). */
export const ATTACHMENT_LIMIT = 25_000_000

/** Null when there is nothing to put in it. */
export function buildReportZip({
  screenshot,
  project,
}: {
  /** PNG bytes. */
  screenshot?: Uint8Array | null
  /** `.spoolmark` bytes (packProject). */
  project?: Uint8Array | null
}): Uint8Array | null {
  const files: Zippable = {}
  // Both are compressed already, so they are stored. The names are fixed: a
  // project's own name can say more than its owner meant to publish.
  if (screenshot) files['screenshot.png'] = [screenshot, { level: 0 }]
  if (project) files['project.spoolmark'] = [project, { level: 0 }]
  return Object.keys(files).length ? zipSync(files) : null
}
