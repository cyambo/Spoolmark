import * as THREE from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import type { Filament, FilamentMix, Sticker } from '../types'
import { assertManifold, prepareBasePart } from './manifold'
import {
  buildMixPartsFromResolvedLayer,
  buildProjectedMixParts,
  buildProjectedTexturedShell,
} from './projectedStickers'
import { resolveFilamentStack } from './stickerStack'

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  // Revoking right after click() can cancel the download in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

function solidMaterial(color: string, name: string) {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(color),
    roughness: 0.55,
    metalness: 0.05,
    name,
  })
}

/** Full-color textured sticker shell projected onto the model surface. */
async function buildTexturedSticker(
  baseGeometry: THREE.BufferGeometry,
  sticker: Sticker,
  parent: THREE.Object3D,
  stack?: { stickers: Sticker[]; objectColorHex: string },
) {
  const geo = await buildProjectedTexturedShell(baseGeometry, sticker, stack)
  if (!geo) {
    throw new Error(`Sticker "${sticker.name}" did not project onto the model`)
  }

  const texture = await new Promise<THREE.Texture>((resolve, reject) => {
    new THREE.TextureLoader().load(
      sticker.imageDataUrl,
      (t) => {
        t.colorSpace = THREE.SRGBColorSpace
        t.flipY = false
        resolve(t)
      },
      undefined,
      () => reject(new Error('Failed to load sticker texture')),
    )
  })

  const mat = new THREE.MeshStandardMaterial({
    map: texture,
    roughness: 0.45,
    metalness: 0.05,
    transparent: true,
    name: sticker.name,
  })

  const mesh = new THREE.Mesh(geo, mat)
  mesh.name = sticker.name
  parent.add(mesh)
}

async function buildQuantizedStickerParts(
  baseGeometry: THREE.BufferGeometry,
  sticker: Sticker,
  mixes: FilamentMix[],
  parent: THREE.Object3D,
  stack?: {
    stickers: Sticker[]
    filaments: Filament[]
    objectFilament: Filament | null
  },
) {
  const byMix = await buildProjectedMixParts(baseGeometry, sticker, mixes, stack)
  if (byMix.size === 0) {
    throw new Error(`Sticker "${sticker.name}" produced no printable mesh`)
  }

  const group = new THREE.Group()
  group.name = sticker.name
  const mixList = mixes.length > 0 ? mixes : []

  for (const [mi, geo] of byMix) {
    const mix = mixList[mi]
    if (!mix) {
      geo.dispose()
      continue
    }
    const name = mix.isPure
      ? `filament_${mix.components[0].filamentIndex + 1}`
      : `mix_${mix.id}`
    const mesh = new THREE.Mesh(geo, solidMaterial(mix.color, name))
    mesh.name = `${sticker.name}_${name}`
    group.add(mesh)
  }

  parent.add(group)
}

export async function exportPrintableGlb(options: {
  baseGeometry: THREE.BufferGeometry
  baseColor: string
  baseName: string
  stickers: Sticker[]
  filaments?: Filament[]
  mixes?: FilamentMix[]
  objectFilament?: Filament | null
  /** standard = textured full color; filament = quantized meshes */
  colorMode?: 'standard' | 'filament'
  filename?: string
}): Promise<{
  /** Why the uploaded model failed the watertight check; it was exported as-is. */
  baseNotWatertight: string | null
}> {
  const {
    baseGeometry,
    baseColor,
    baseName,
    stickers,
    filaments = [],
    mixes,
    objectFilament = null,
    colorMode = 'standard',
    filename = 'spoolmark.glb',
  } = options

  const root = new THREE.Group()
  root.name = 'Spoolmark'

  const baseLabel = baseName || 'Base'
  // Same rule as the 3MF: a model that isn't watertight is exported as-is
  // (with a note) instead of refusing the whole export.
  const { geometry: baseGeo, notWatertight: baseNotWatertight } = await prepareBasePart(
    baseGeometry,
    baseLabel,
  )
  if (!baseGeo.getAttribute('normal')) baseGeo.computeVertexNormals()
  const base = new THREE.Mesh(baseGeo, solidMaterial(baseColor, baseLabel))
  base.name = baseLabel
  root.add(base)

  if (colorMode === 'standard') {
    const stack = { stickers, objectColorHex: baseColor }
    for (const sticker of stickers) {
      await buildTexturedSticker(baseGeometry, sticker, root, stack)
    }
  } else if (filaments.length > 0) {
    const resolved = await resolveFilamentStack({
      baseGeometry,
      stickers,
      filaments,
      objectFilament: objectFilament ?? filaments[0] ?? null,
    })
    for (let i = 0; i < resolved.length; i++) {
      const layer = resolved[i]
      const byMix = buildMixPartsFromResolvedLayer(layer)
      if (byMix.size === 0) {
        throw new Error(`Sticker "${layer.sticker.name}" produced no printable mesh`)
      }
      const group = new THREE.Group()
      group.name = layer.sticker.name
      for (const [mi, geo] of byMix) {
        const mix = layer.mixes[mi]
        if (!mix) {
          geo.dispose()
          continue
        }
        const name = mix.isPure
          ? `filament_${mix.components[0].filamentIndex + 1}`
          : `mix_${mix.id}`
        const mesh = new THREE.Mesh(geo, solidMaterial(mix.color, name))
        mesh.name = `${layer.sticker.name}_${name}`
        group.add(mesh)
      }
      root.add(group)
    }
  } else if (mixes && mixes.length > 0) {
    for (const sticker of stickers) {
      await buildQuantizedStickerParts(baseGeometry, sticker, mixes, root)
    }
  }

  // Watertight-check every sticker solid Spoolmark built. Shells are only
  // checked, never replaced: a Manifold round trip drops their UVs (the
  // sticker image). The base was handled by prepareBasePart above.
  const meshes: THREE.Mesh[] = []
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj !== base) meshes.push(obj)
  })
  for (const mesh of meshes) await assertManifold(mesh.geometry, mesh.name || 'mesh')

  const exporter = new GLTFExporter()
  const result = await exporter.parseAsync(root, {
    binary: true,
    onlyVisible: false,
  })

  const blob =
    result instanceof ArrayBuffer
      ? new Blob([result], { type: 'model/gltf-binary' })
      : new Blob([JSON.stringify(result)], { type: 'model/gltf+json' })

  downloadBlob(blob, filename)

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose()
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
      for (const m of mats) {
        if (m.map) m.map.dispose()
        m.dispose()
      }
    }
  })

  return { baseNotWatertight }
}
