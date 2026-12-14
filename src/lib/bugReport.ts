/**
 * "Report a bug": a link to a new GitHub issue on the bug report form
 * (.github/ISSUE_TEMPLATE/bug_report.yml), with its diagnostics field filled
 * in. Nothing is sent: the user reviews the issue on GitHub and submits it.
 */

export const ISSUES_NEW_URL = 'https://github.com/cyambo/Spoolmark/issues/new'

export interface BugReportInfo {
  commit: string
  colorMode: string
  slicerTarget: string
  modelKind: string | null
  stickerCount: number
  filamentCount: number
  userAgent: string
  webSerial: boolean
  location: string
}

export function bugReportDiagnostics(info: BugReportInfo): string {
  const lines = [
    `App build: ${info.commit}`,
    `Page: ${info.location}`,
    `Browser: ${info.userAgent}`,
    `Web Serial: ${info.webSerial ? 'yes' : 'no'}`,
    `Mode: ${info.colorMode}`,
  ]
  if (info.colorMode === 'filament') {
    lines.push(`Slicer target: ${info.slicerTarget}`, `Filaments: ${info.filamentCount}`)
  }
  lines.push(`Model: ${info.modelKind ?? 'none loaded'}`, `Stickers: ${info.stickerCount}`)
  return lines.join('\n')
}

export function bugReportUrl(info: BugReportInfo): string {
  const params = new URLSearchParams({
    template: 'bug_report.yml',
    diagnostics: bugReportDiagnostics(info),
  })
  return `${ISSUES_NEW_URL}?${params.toString()}`
}
