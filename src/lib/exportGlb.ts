import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import type { Filament, FilamentMix, Sticker } from '../types'
import { loadImage, matchColorHex, quantizeStickerToPalette } from './color'
import { stickerCenterOffset, stickerDepthMm } from './stickerFrame'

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

function orientStickerGroup(
  group: THREE.Group,
  sticker: Sticker,
) {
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

/** Full-color textured sticker shell (standard mode). */
async function buildTexturedSticker(sticker: Sticker, parent: THREE.Object3D) {
  const depth = stickerDepthMm(
    sticker.mode,
    sticker.raiseMm,
    sticker.recessMm,
    sticker.shellMm,
  )
  const offset = stickerCenterOffset(
    sticker.mode,
    sticker.raiseMm,
    sticker.recessMm,
    sticker.shellMm,
  )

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

  const usesColor = sticker.mode === 'color' || sticker.mode === 'combined'
  const depth = stickerDepthMm(
    sticker.mode,
    sticker.raiseMm,
    sticker.recessMm,
    sticker.shellMm,
  )
  const offset = stickerCenterOffset(
    sticker.mode,
    sticker.raiseMm,
    sticker.recessMm,
    sticker.shellMm,
  )

  const grid = Math.max(
    8,
    Math.min(64, Math.round(Math.max(sticker.width, sticker.height) * 8)),
  )
  const gridW = grid
  const gridH = Math.max(8, Math.round(grid * (sticker.height / Math.max(sticker.width, 0.001))))

  const palette = mixes.map((m) => matchColorHex(m))
  let indices: Int16Array

  if (usesColor) {
    indices = await quantizeStickerToPalette(
      sticker.imageDataUrl,
      palette,
      gridW,
      gridH,
      Math.min(sticker.maxColors, mixes.length),
    )
  } else {
    indices = new Int16Array(gridW * gridH).fill(0)
    const img = await loadImage(sticker.imageDataUrl)
    const canvas = document.createElement('canvas')
    canvas.width = gridW
    canvas.height = gridH
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.drawImage(img, 0, 0, gridW, gridH)
    const { data } = ctx.getImageData(0, 0, gridW, gridH)
    for (let i = 0; i < indices.length; i++) {
      if (data[i * 4 + 3] < 24) indices[i] = -1
    }
  }

  const cellW = sticker.width / gridW
  const cellH = sticker.height / gridH
  const byMix = new Map<number, THREE.BufferGeometry[]>()

  for (let gy = 0; gy < gridH; gy++) {
    for (let gx = 0; gx < gridW; gx++) {
      const idx = indices[gy * gridW + gx]
      if (idx < 0) continue
      const lx = (gx + 0.5) / gridW - 0.5
      const ly = 0.5 - (gy + 0.5) / gridH
      const box = new THREE.BoxGeometry(cellW * 0.98, cellH * 0.98, depth)
      box.translate(lx * sticker.width, ly * sticker.height, offset)
      const list = byMix.get(idx) ?? []
      list.push(box)
      byMix.set(idx, list)
    }
  }

  const group = new THREE.Group()
  orientStickerGroup(group, sticker)

  for (const [mi, geoms] of byMix) {
    const mix = mixes[mi]
    if (!mix || geoms.length === 0) continue
    const merged = mergeGeometries(geoms, false)
    for (const g of geoms) g.dispose()
    if (!merged) continue
    const name = mix.isPure
      ? `filament_${mix.components[0].filamentIndex + 1}`
      : `mix_${mix.id}`
    const mesh = new THREE.Mesh(merged, solidMaterial(mix.color, name))
    mesh.name = `${sticker.name}_${name}`
    group.add(mesh)
  }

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
    filename = 'stick-stl.glb',
  } = options

  const root = new THREE.Group()
  root.name = 'StickSTL'

  const base = new THREE.Mesh(
    baseGeometry.clone(),
    solidMaterial(baseColor, baseName),
  )
  base.name = baseName || 'Base'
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
