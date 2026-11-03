import * as THREE from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import type { Filament, FilamentMix, Sticker } from '../types'
import { ensureManifoldGeometry } from './manifold'
import { buildProjectedMixParts, buildProjectedTexturedShell } from './projectedStickers'

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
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
) {
  const geo = await buildProjectedTexturedShell(baseGeometry, sticker)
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
) {
  if (mixes.length === 0) return

  const byMix = await buildProjectedMixParts(baseGeometry, sticker, mixes)
  if (byMix.size === 0) {
    throw new Error(`Sticker "${sticker.name}" produced no printable mesh`)
  }

  const group = new THREE.Group()
  group.name = sticker.name

  for (const [mi, geo] of byMix) {
    const mix = mixes[mi]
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

async function buildStickerParts(
  baseGeometry: THREE.BufferGeometry,
  sticker: Sticker,
  filaments: Filament[],
  parent: THREE.Object3D,
) {
  const mixes: FilamentMix[] = filaments.map((f, i) => ({
    id: `pure-${i}`,
    color: f.color,
    apparentColor: f.color,
    components: [{ filamentIndex: i, ratio: 1 }],
    isPure: true,
  }))
  await buildQuantizedStickerParts(baseGeometry, sticker, mixes, parent)
}

export async function exportPrintableGlb(options: {
  baseGeometry: THREE.BufferGeometry
  baseColor: string
  baseName: string
  stickers: Sticker[]
  filaments?: Filament[]
  mixes?: FilamentMix[]
  /** standard = textured full color; filament = quantized meshes */
  colorMode?: 'standard' | 'filament'
  filename?: string
}): Promise<void> {
  const {
    baseGeometry,
    baseColor,
    baseName,
    stickers,
    filaments = [],
    mixes,
    colorMode = 'standard',
    filename = 'spoolmark.glb',
  } = options

  const root = new THREE.Group()
  root.name = 'Spoolmark'

  const baseLabel = baseName || 'Base'
  const base = new THREE.Mesh(baseGeometry.clone(), solidMaterial(baseColor, baseLabel))
  base.name = baseLabel
  root.add(base)

  for (const sticker of stickers) {
    if (colorMode === 'standard') {
      await buildTexturedSticker(baseGeometry, sticker, root)
    } else if (mixes && mixes.length > 0) {
      await buildQuantizedStickerParts(baseGeometry, sticker, mixes, root)
    } else {
      await buildStickerParts(baseGeometry, sticker, filaments, root)
    }
  }

  // Watertight-check every solid mesh (base + sticker shells).
  const meshes: THREE.Mesh[] = []
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) meshes.push(obj)
  })
  for (const mesh of meshes) {
    await manifoldizeMesh(mesh, mesh.name || 'mesh')
  }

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
}

async function manifoldizeMesh(mesh: THREE.Mesh, label: string) {
  const { geometry } = await ensureManifoldGeometry(mesh.geometry, label)
  mesh.geometry.dispose()
  mesh.geometry = geometry
}
