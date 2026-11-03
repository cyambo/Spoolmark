import * as THREE from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import type { Filament, FilamentMix, Sticker } from '../types'
import { matchColorHex, quantizeStickerToPalette } from './color'
import { normalizeStickerMode, stickerCenterOffset, stickerDepthMm } from './stickerFrame'
import { ensureManifoldGeometry } from './manifold'
import {
  extrudeAlphaSilhouette,
  geometriesFromIndexGrid,
  silhouetteSampleSize,
} from './stickerSilhouette'

function downloadBlob(blob: Blob, filename: string) {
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

function orientStickerGroup(group: THREE.Group, sticker: Sticker) {
  group.name = sticker.name
  group.position.set(...sticker.position)

  const z = new THREE.Vector3(...sticker.normal).normalize()
  const up = Math.abs(z.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)
  const x = new THREE.Vector3().crossVectors(up, z).normalize()
  const y = new THREE.Vector3().crossVectors(z, x).normalize()
  const basis = new THREE.Matrix4().makeBasis(x, y, z)
  const q = new THREE.Quaternion().setFromRotationMatrix(basis)
  q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), sticker.rotation))
  group.quaternion.copy(q)
}

async function manifoldizeMesh(mesh: THREE.Mesh, label: string) {
  const { geometry } = await ensureManifoldGeometry(mesh.geometry, label)
  mesh.geometry.dispose()
  mesh.geometry = geometry
}

/** Full-color textured sticker shell (standard mode). */
async function buildTexturedSticker(sticker: Sticker, parent: THREE.Object3D) {
  const mode = normalizeStickerMode(sticker.mode)
  const depth = stickerDepthMm(mode, sticker.raiseMm, sticker.shellMm)
  const offset = stickerCenterOffset(mode, sticker.raiseMm, sticker.shellMm)

  const texture = await new Promise<THREE.Texture>((resolve, reject) => {
    new THREE.TextureLoader().load(
      sticker.imageDataUrl,
      (t) => {
        t.colorSpace = THREE.SRGBColorSpace
        t.flipY = true
        resolve(t)
      },
      undefined,
      () => reject(new Error('Failed to load sticker texture')),
    )
  })

  const geo = new THREE.BoxGeometry(sticker.width, sticker.height, depth)
  geo.translate(0, 0, offset)
  const mat = new THREE.MeshStandardMaterial({
    map: texture,
    roughness: 0.45,
    metalness: 0.05,
    transparent: true,
    name: sticker.name,
  })

  const group = new THREE.Group()
  orientStickerGroup(group, sticker)
  const mesh = new THREE.Mesh(geo, mat)
  mesh.name = sticker.name
  group.add(mesh)
  parent.add(group)
}

async function buildQuantizedStickerParts(
  sticker: Sticker,
  mixes: FilamentMix[],
  parent: THREE.Object3D,
) {
  if (mixes.length === 0) return

  const mode = normalizeStickerMode(sticker.mode)
  const usesColor = mode === 'color'
  const depth = stickerDepthMm(mode, sticker.raiseMm, sticker.shellMm)
  const offset = stickerCenterOffset(mode, sticker.raiseMm, sticker.shellMm)

  const group = new THREE.Group()
  orientStickerGroup(group, sticker)

  const addMixMesh = (mi: number, geo: THREE.BufferGeometry) => {
    const mix = mixes[mi]
    if (!mix) {
      geo.dispose()
      return
    }
    const name = mix.isPure
      ? `filament_${mix.components[0].filamentIndex + 1}`
      : `mix_${mix.id}`
    const mesh = new THREE.Mesh(geo, solidMaterial(mix.color, name))
    mesh.name = `${sticker.name}_${name}`
    group.add(mesh)
  }

  if (!usesColor) {
    // Raise emboss: smooth alpha silhouette (holes supported); does not cut the base mesh.
    const geo = await extrudeAlphaSilhouette(
      sticker.imageDataUrl,
      sticker.width,
      sticker.height,
      depth,
      offset,
    )
    if (geo) addMixMesh(0, geo)
    parent.add(group)
    return
  }

  const { gridW, gridH } = silhouetteSampleSize(sticker.width, sticker.height)
  const indices = await quantizeStickerToPalette(
    sticker.imageDataUrl,
    mixes.map((m) => matchColorHex(m)),
    gridW,
    gridH,
    Math.min(sticker.maxColors, mixes.length),
  )
  const byMix = geometriesFromIndexGrid(
    indices,
    gridW,
    gridH,
    sticker.width,
    sticker.height,
    depth,
    offset,
  )
  for (const [mi, geo] of byMix) addMixMesh(mi, geo)

  parent.add(group)
}

/** @deprecated Prefer buildQuantizedStickerParts with mixes; kept for filament-less callers. */
async function buildStickerParts(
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
  await buildQuantizedStickerParts(sticker, mixes, parent)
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
      await buildTexturedSticker(sticker, root)
    } else if (mixes && mixes.length > 0) {
      await buildQuantizedStickerParts(sticker, mixes, root)
    } else {
      await buildStickerParts(sticker, filaments, root)
    }
  }

  // Watertight-check every solid mesh (base + sticker shells).
  const meshJobs: Promise<void>[] = []
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      meshJobs.push(manifoldizeMesh(obj, obj.name || 'part'))
    }
  })
  await Promise.all(meshJobs)

  const exporter = new GLTFExporter()
  const result = await exporter.parseAsync(root, {
    binary: true,
    onlyVisible: true,
  })

  const blob =
    result instanceof ArrayBuffer
      ? new Blob([result], { type: 'model/gltf-binary' })
      : new Blob([JSON.stringify(result)], { type: 'model/gltf+json' })

  downloadBlob(blob, filename.endsWith('.glb') ? filename : `${filename}.glb`)

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose()
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
      for (const m of mats) m.dispose()
    }
  })
}

export { buildQuantizedStickerParts, downloadBlob }
