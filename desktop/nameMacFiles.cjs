// electron-builder only knows chips as x64 and arm64. Give the Mac downloads
// names a person can choose between.
const fs = require('node:fs')

const NAMES = { x64: 'intel', arm64: 'apple-silicon' }

module.exports = ({ artifactPaths }) => {
  for (const file of artifactPaths) {
    const renamed = file.replace(/-(x64|arm64)\.dmg$/, (_, arch) => `-${NAMES[arch]}.dmg`)
    if (renamed !== file) fs.renameSync(file, renamed)
  }
}
