import assert from 'node:assert/strict'
import { bugReportDiagnostics, bugReportUrl, ISSUES_NEW_URL, type BugReportInfo } from './bugReport'

const info: BugReportInfo = {
  version: '0.1.0+abc1234',
  commit: 'abc1234',
  slicerTarget: 'orca',
  layerHeightMm: 0.2,
  mixSublayers: false,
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
assert.match(diag, /App version: 0\.1\.0\+abc1234/)
assert.match(bugReportDiagnostics({ ...info, desktop: true }), /Desktop app: yes/)
assert.match(bugReportDiagnostics({ ...info, offlineCopy: true }), /Offline copy: in use/)
assert.doesNotMatch(bugReportDiagnostics(info), /Offline copy/)
assert.doesNotMatch(diag, /Desktop app/)
assert.match(diag, /App build: abc1234/)
assert.match(diag, /Browser: TestBrowser\/1\.0 & co/)
assert.match(diag, /Slicer target: orca/)
assert.match(diag, /Filaments: 4\n/)
assert.match(bugReportDiagnostics({ ...info, unusedFilamentCount: 1 }), /Filaments: 4, 1 not used/)
assert.match(diag, /Stickers: 3/)
assert.doesNotMatch(diag, /image adjustments/, 'no adjusted stickers: nothing extra')
assert.match(bugReportDiagnostics({ ...info, adjustedStickerCount: 2 }), /Stickers: 3, 2 with image adjustments/)
assert.doesNotMatch(diag, /relief/, 'no relief stickers: nothing extra')
assert.match(bugReportDiagnostics({ ...info, reliefStickerCount: 1 }), /Stickers: 3, 1 with relief/)
assert.match(bugReportDiagnostics({ ...info, modelPaintSteps: 1, modelPattern: 'dots' }), /Model paint steps: 1, dots pattern/)
assert.match(bugReportDiagnostics({ ...info, colorHeightStickerCount: 2 }), /Stickers: 3, 2 with color heights/)
assert.match(
  bugReportDiagnostics({ ...info, qrStickerCount: 1, patternStickerCount: 2, paintedStickerCount: 3 }),
  /QR code stickers: 1\nPattern stickers: 2\nStickers with a painted area: 3/,
)
assert.match(bugReportDiagnostics({ ...info, modelPaintSteps: 4 }), /Model paint steps: 4/)
assert.doesNotMatch(diag, /Project fonts/)
assert.doesNotMatch(diag, /Model rotation/)
assert.match(bugReportDiagnostics({ ...info, printSpin: 90 }), /Model rotation: 90°/)
assert.match(bugReportDiagnostics({ ...info, projectFontCount: 2 }), /Project fonts: 2/)

assert.match(diag, /Mix layers: 0\.2 mm, sub-layers off/)
assert.match(bugReportDiagnostics({ ...info, mixSublayers: true }), /sub-layers on/)
assert.doesNotMatch(
  bugReportDiagnostics({ ...info, slicerTarget: 'prusa' }),
  /Mix layers/,
  'Prusa prints mixes as solid slots: no layer limit to report',
)
assert.match(bugReportDiagnostics({ ...info, slicerTarget: 'prusa' }), /Layer height: 0\.2 mm/)

// Seconds per change only when the user set their own.
assert.doesNotMatch(diag, /Seconds per change/)
assert.match(bugReportDiagnostics({ ...info, changeSeconds: 45 }), /Seconds per change: 45 \(set by user\)/)

// Snapmaker Orca has no Sub-layers setting: the line leaves it out.
{
  const snap = bugReportDiagnostics({ ...info, slicerTarget: 'snapmaker', mixSublayers: true })
  assert.match(snap, /Slicer target: snapmaker/)
  assert.match(snap, /Mix layers: 0\.2 mm$/m)
}

// Google Fonts: on unless turned off in Preferences.
assert.match(diag, /Google Fonts: on/)
assert.match(bugReportDiagnostics({ ...info, googleFonts: false }), /Google Fonts: off/)
assert.match(bugReportDiagnostics({ ...info, autoAlign: false }), /Auto align: off/)
assert.doesNotMatch(bugReportDiagnostics({ ...info, autoAlign: true }), /Auto align/)
assert.match(bugReportDiagnostics({ ...info, hiddenSidebars: { left: false, right: true } }), /Hidden sidebars: right/)
assert.doesNotMatch(bugReportDiagnostics({ ...info, hiddenSidebars: { left: false, right: false } }), /sidebars/)
assert.match(diag, /Web Serial: yes/)
assert.doesNotMatch(diag, /Tag reader/)
assert.match(bugReportDiagnostics({ ...info, tagReaderFlipper: true }), /Tag reader: Flipper Zero/)

// Hidden slicers only when there are some.
assert.doesNotMatch(diag, /Hidden slicers/)
assert.match(bugReportDiagnostics({ ...info, hiddenSlicers: ['bambu', 'prusa'] }), /Hidden slicers: bambu, prusa/)

const noModel = bugReportDiagnostics({ ...info, modelKind: null })
assert.match(noModel, /Model: none loaded/)

console.log('bugReport tests passed')
