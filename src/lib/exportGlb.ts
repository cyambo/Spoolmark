import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import type { Filament, Sticker } from '../types'
import { quantizeStickerToPalette, loadImage } from './color'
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

async function buildStickerParts(
  sticker: Sticker,
  filaments: Filament[],
  parent: THREE.Object3D,
) {
  if (filaments.length === 0) return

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
    Math.min(28, Math.round(Math.max(sticker.width, sticker.height) * 3)),
  )
  const gridW = grid
  const gridH = Math.max(8, Math.round(grid * (sticker.height / Math.max(sticker.width, 0.001))))

  const palette = filaments.map((f) => f.color)
  let indices: Int16Array

  if (usesColor) {
    indices = await quantizeStickerToPalette(
      sticker.imageDataUrl,
      palette,
      gridW,
      gridH,
      Math.min(sticker.maxColors, filaments.length),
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
  const byFilament = new Map<number, THREE.BufferGeometry[]>()

  for (let gy = 0; gy < gridH; gy++) {
    for (let gx = 0; gx < gridW; gx++) {
      const idx = indices[gy * gridW + gx]
      if (idx < 0) continue
      const lx = (gx + 0.5) / gridW - 0.5
      const ly = 0.5 - (gy + 0.5) / gridH
      const box = new THREE.BoxGeometry(cellW * 0.98, cellH * 0.98, depth)
      box.translate(lx * sticker.width, ly * sticker.height, offset)
      const list = byFilament.get(idx) ?? []
      list.push(box)
      byFilament.set(idx, list)
    }
  }

  const group = new THREE.Group()
  group.name = sticker.name
  group.position.set(...sticker.position)

  // Orient +Z to surface normal, then apply in-plane spin
  const z = new THREE.Vector3(...sticker.normal).normalize()
  const up = Math.abs(z.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)
  const x = new THREE.Vector3().crossVectors(up, z).normalize()
  const y = new THREE.Vector3().crossVectors(z, x).normalize()
  const basis = new THREE.Matrix4().makeBasis(x, y, z)
  const q = new THREE.Quaternion().setFromRotationMatrix(basis)
  q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), sticker.rotation))
  group.quaternion.copy(q)

  for (const [fi, geoms] of byFilament) {
    const filament = filaments[fi]
    if (!filament || geoms.length === 0) continue
    const merged = mergeGeometries(geoms, false)
    for (const g of geoms) g.dispose()
    if (!merged) continue
    const mesh = new THREE.Mesh(merged, solidMaterial(filament.color, filament.name))
    mesh.name = `${sticker.name}_${filament.name}`
    mesh.userData.filamentId = filament.id
    mesh.userData.cellCount = geoms.length
    group.add(mesh)
  }

  if (group.children.length === 0) {
    throw new Error(`Sticker "${sticker.name}" produced no printable mesh`)
  }

  parent.add(group)
}

export async function exportPrintableGlb(options: {
  baseGeometry: THREE.BufferGeometry
  baseColor: string
  baseName: string
  stickers: Sticker[]
  filaments: Filament[]
  filename?: string
}): Promise<void> {
  const {
    baseGeometry,
    baseColor,
    baseName,
    stickers,
    filaments,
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
    await buildStickerParts(sticker, filaments, root)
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
