import assert from 'node:assert/strict'
import { bugReportDiagnostics, bugReportUrl, ISSUES_NEW_URL, type BugReportInfo } from './bugReport'

const info: BugReportInfo = {
  commit: 'abc1234',
  colorMode: 'filament',
  slicerTarget: 'orca',
  modelKind: 'stl',
  stickerCount: 3,
  filamentCount: 4,
  userAgent: 'TestBrowser/1.0 & co',
  webSerial: true,
  location: 'https://spoolmark.com/',
}

const url = new URL(bugReportUrl(info))
assert.equal(`${url.origin}${url.pathname}`, ISSUES_NEW_URL)
assert.equal(url.searchParams.get('template'), 'bug_report.yml')
const diag = url.searchParams.get('diagnostics') ?? ''
assert.equal(diag, bugReportDiagnostics(info))
assert.match(diag, /App build: abc1234/)
assert.match(diag, /Browser: TestBrowser\/1\.0 & co/)
assert.match(diag, /Slicer target: orca/)
assert.match(diag, /Filaments: 4/)
assert.match(diag, /Stickers: 3/)

const standard = bugReportDiagnostics({ ...info, colorMode: 'standard', modelKind: null })
assert.doesNotMatch(standard, /Slicer target/)
assert.match(standard, /Model: none loaded/)

console.log('bugReport tests passed')
