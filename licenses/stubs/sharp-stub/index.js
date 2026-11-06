'use strict'

function unavailable() {
  throw new Error(
    'sharp is stubbed out in Spoolmark. The browser build does not use Node image codecs from manifold-3d / gltf-transform.',
  )
}

module.exports = unavailable
module.exports.default = unavailable
module.exports.sharp = unavailable
