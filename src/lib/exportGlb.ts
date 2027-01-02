import * as THREE from 'three'
import { livePaint, paintedGeometry, paintMesh } from './modelPaint'
import type { ModelDab } from '../types'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import type { Sticker } from '../types'
import { assertManifold, prepareBasePart } from './manifold'
import { buildProjectedTexturedShell, buildRiserFromResolvedLayer } from './projectedStickers'
import { downloadBlob } from './download'
import { adjustedImageDataUrl, resolveStandardStack, stickerLevelsTop, type ResolvedStackLayer } from './stickerStack'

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
  layer?: ResolvedStackLayer,
) {
  const geo = await buildProjectedTexturedShell(baseGeometry, sticker, layer)
  if (!geo) {
    throw new Error(`Sticker "${sticker.name}" did not project onto the model`)
  }

  // The image as the sticker's Edit image sliders leave it.
  const imageUrl = await adjustedImageDataUrl(sticker)
  const texture = await new Promise<THREE.Texture>((resolve, reject) => {
    new THREE.TextureLoader().load(
      imageUrl,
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

/** Meters per millimeter: Spoolmark works in mm, glTF is in meters. */
export const GLTF_METRES_PER_MM = 0.001

/**
 * Transform from model file coordinates (mm, with the model's own up axis)
 * to glTF's (meters, +Y up). Z-up models (STL) turn upright: (x, y, z) →
 * (x, z, −y). Y-up models (OBJ) only change units.
 */
export function gltfExportMatrix(up: 'y' | 'z'): THREE.Matrix4 {
  const m = new THREE.Matrix4().makeScale(GLTF_METRES_PER_MM, GLTF_METRES_PER_MM, GLTF_METRES_PER_MM)
  if (up === 'z') m.premultiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2))
  return m
}

/**
 * Full-color GLB: the model in one solid color (the object filament's) with
 * each sticker as a textured shell that keeps the image's own colors, for
 * full-color printers, print services and renders.
 */
export async function exportPrintableGlb(options: {
  baseGeometry: THREE.BufferGeometry
  baseColor: string
  baseName: string
  stickers: Sticker[]
  /**
   * The model file's up axis: STL is Z-up, OBJ Y-up. The GLB is written the
   * way glTF defines it (meters, +Y up), so viewers and Blender show the
   * model upright and at its real size. Default 'z'.
   */
  modelUp?: 'y' | 'z'
  /** Color painted on the model, and the color of each filament it names. */
  paint?: readonly ModelDab[]
  filaments?: readonly { id: string; color: string }[]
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
    modelUp = 'z',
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
  const filaments = options.filaments ?? []
  const painted = livePaint(options.paint, filaments)
  if (painted.length) {
    const colors = new Map(filaments.map((f) => [f.id, f.color]))
    base.geometry = paintedGeometry(paintMesh(baseGeo, painted), (id) => (id && colors.get(id)) || baseColor)
    baseGeo.dispose()
    base.material = new THREE.MeshStandardMaterial({ name: baseLabel, vertexColors: true, roughness: 0.6, metalness: 0 })
  }
  base.name = baseLabel
  root.add(base)

  // One stack resolve serves every sticker's shell and the risers. A lone
  // sticker has nothing to stack on, so its shell skips it.
  const needsStack = stickers.length > 1 || stickers.some(stickerLevelsTop)
  const layers = needsStack
    ? await resolveStandardStack({ baseGeometry, stickers, objectColorHex: baseColor })
    : null
  for (let i = 0; i < stickers.length; i++) {
    await buildTexturedSticker(baseGeometry, stickers[i], root, stickers.length > 1 ? layers?.[i] : undefined)
  }

  // Level top: the risers stickers sit on, in the model's color.
  if (layers && stickers.some(stickerLevelsTop)) {
    for (const layer of layers) {
      const geo = buildRiserFromResolvedLayer(layer)
      if (!geo) continue
      const name = `${layer.sticker.name} riser`
      const mesh = new THREE.Mesh(geo, solidMaterial(baseColor, name))
      mesh.name = name
      root.add(mesh)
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

  // mm / model-up → glTF meters / +Y up, baked into the vertices so loaders
  // that ignore node transforms read it the same way.
  const toGltf = gltfExportMatrix(modelUp)
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) obj.geometry.applyMatrix4(toGltf)
  })

  const exporter = new GLTFExporter()
  const result = await exporter.parseAsync(root, {
    binary: true,
    onlyVisible: false,
  })

  // binary: true always yields the GLB as an ArrayBuffer.
  const blob = new Blob([result as ArrayBuffer], { type: 'model/gltf-binary' })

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
