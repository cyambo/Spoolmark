import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Filament, Sticker } from '../types'
import { quantizeStickerToPalette, loadImage } from './color'
import { applyStickerBooleans } from './stickerBoolean'
import {
  buildProjectedCellPrism,
  projectStickerField,
  stickerProjectionRes,
  type ProjectionField,
} from './stickerProjection'
import { stackStickerGrid, stickerStackOptions, stickerUsesStack } from './tdStack'

function solidMaterial(color: string, name: string) {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(color),
    roughness: 0.55,
    metalness: 0.05,
    name,
  })
}

function addMergedFilamentMeshes(
  group: THREE.Group,
  sticker: Sticker,
  filaments: Filament[],
  byFilament: Map<number, THREE.BufferGeometry[]>,
) {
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
}

async function cellMask(
  sticker: Sticker,
  filaments: Filament[],
  gridW: number,
  gridH: number,
): Promise<Int16Array> {
  if (sticker.mode === 'color' || sticker.mode === 'combined') {
    return quantizeStickerToPalette(
      sticker.imageDataUrl,
      filaments.map((f) => f.color),
      gridW,
      gridH,
      Math.min(sticker.maxColors, filaments.length),
    )
  }
  const indices = new Int16Array(gridW * gridH).fill(0)
  const img = await loadImage(sticker.imageDataUrl)
  const canvas = document.createElement('canvas')
  canvas.width = gridW
  canvas.height = gridH
  const ctx = canvas.getContext('2d')
  if (!ctx) return indices
  ctx.drawImage(img, 0, 0, gridW, gridH)
  const { data } = ctx.getImageData(0, 0, gridW, gridH)
  for (let i = 0; i < indices.length; i++) {
    if (data[i * 4 + 3] < 24) indices[i] = -1
  }
  return indices
}

function pushCell(
  byFilament: Map<number, THREE.BufferGeometry[]>,
  field: ProjectionField,
  gx: number,
  gy: number,
  filamentIndex: number,
  inner: number,
  outer: number,
) {
  if (outer - inner < 0.01) return
  const prism = buildProjectedCellPrism(field, gx, gy, inner, outer)
  if (!prism) return
  const list = byFilament.get(filamentIndex) ?? []
  list.push(prism)
  byFilament.set(filamentIndex, list)
}

async function buildNearestParts(
  sticker: Sticker,
  filaments: Filament[],
  field: ProjectionField,
  byFilament: Map<number, THREE.BufferGeometry[]>,
) {
  const indices = await cellMask(sticker, filaments, field.gridW, field.gridH)
  const inner =
    sticker.mode === 'recess'
      ? -sticker.recessMm
      : sticker.mode === 'combined'
        ? -sticker.recessMm
        : 0.02
  const outer =
    sticker.mode === 'raise'
      ? sticker.raiseMm
      : sticker.mode === 'combined'
        ? sticker.raiseMm
        : sticker.mode === 'recess'
          ? 0
          : 0.02 + sticker.shellMm

  for (let gy = 0; gy < field.gridH; gy++) {
    for (let gx = 0; gx < field.gridW; gx++) {
      const idx = indices[gy * field.gridW + gx]
      if (idx < 0) continue
      pushCell(byFilament, field, gx, gy, idx, inner, outer)
    }
  }
}

async function buildStackedParts(
  sticker: Sticker,
  filaments: Filament[],
  baseColor: string,
  field: ProjectionField,
  byFilament: Map<number, THREE.BufferGeometry[]>,
) {
  const options = stickerStackOptions(sticker)
  const recipes = await stackStickerGrid(
    sticker.imageDataUrl,
    filaments,
    baseColor,
    field.gridW,
    field.gridH,
    options,
  )

  for (let gy = 0; gy < field.gridH; gy++) {
    for (let gx = 0; gx < field.gridW; gx++) {
      const recipe = recipes[gy * field.gridW + gx]
      if (!recipe || recipe.runs.length === 0) continue
      const stackH = recipe.layerIndices.length * options.layerHeightMm
      let cursor =
        sticker.mode === 'recess'
          ? -stackH
          : sticker.mode === 'combined'
            ? -sticker.recessMm
            : 0.02
      for (const run of recipe.runs) {
        pushCell(
          byFilament,
          field,
          gx,
          gy,
          run.filamentIndex,
          cursor,
          cursor + run.thicknessMm,
        )
        cursor += run.thicknessMm
      }
    }
  }
}

async function buildStickerParts(
  sticker: Sticker,
  filaments: Filament[],
  parent: THREE.Object3D,
  baseColor: string,
  baseGeometry: THREE.BufferGeometry,
) {
  if (filaments.length === 0) return

  const { gridW, gridH } = stickerProjectionRes(sticker)
  const field = projectStickerField(baseGeometry, sticker, gridW, gridH)
  const byFilament = new Map<number, THREE.BufferGeometry[]>()

  if (stickerUsesStack(sticker)) {
    await buildStackedParts(sticker, filaments, baseColor, field, byFilament)
  } else {
    await buildNearestParts(sticker, filaments, field, byFilament)
  }

  const group = new THREE.Group()
  group.name = sticker.name
  group.userData.coverage = field.coverage
  addMergedFilamentMeshes(group, sticker, filaments, byFilament)

  if (group.children.length === 0) {
    throw new Error(`Sticker "${sticker.name}" produced no printable mesh`)
  }

  parent.add(group)
}

export function listMeshNames(root: THREE.Object3D): string[] {
  const names: string[] = []
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) names.push(obj.name)
  })
  return names
}

export function disposePrintableScene(root: THREE.Object3D) {
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return
    obj.geometry.dispose()
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
    for (const m of mats) m.dispose()
  })
}

export async function buildPrintableScene(options: {
  baseGeometry: THREE.BufferGeometry
  baseColor: string
  baseName: string
  stickers: Sticker[]
  filaments: Filament[]
}): Promise<THREE.Group> {
  const { baseGeometry, baseColor, baseName, stickers, filaments } = options

  const root = new THREE.Group()
  root.name = 'StickSTL'

  const booleaned = await applyStickerBooleans(baseGeometry, stickers)
  const base = new THREE.Mesh(booleaned.geometry, solidMaterial(baseColor, baseName))
  base.name = baseName || 'Base'
  base.userData.booleanOperations = booleaned.operations
  root.add(base)

  for (const sticker of stickers) {
    await buildStickerParts(sticker, filaments, root, baseColor, baseGeometry)
  }

  root.updateMatrixWorld(true)
  return root
}
