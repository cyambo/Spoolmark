import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import JSZip from 'jszip'
import type { Filament, FilamentMix, SlicerTarget, Sticker } from '../types'
import {
  buildFilamentMixPalette,
  loadImage,
  matchColorHex,
  quantizeStickerToPalette,
  selectMixesForImage,
} from './color'
import { downloadBlob } from './exportGlb'
import { stickerCenterOffset, stickerDepthMm } from './stickerFrame'

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function geometryToMeshXml(geometry: THREE.BufferGeometry): string {
  const geo = geometry.index ? geometry.toNonIndexed() : geometry.clone()
  const pos = geo.getAttribute('position')
  if (!pos) return '<vertices/><triangles/>'

  const vertices: string[] = []
  for (let i = 0; i < pos.count; i++) {
    vertices.push(
      `<vertex x="${pos.getX(i).toFixed(5)}" y="${pos.getY(i).toFixed(5)}" z="${pos.getZ(i).toFixed(5)}"/>`,
    )
  }

  const triangles: string[] = []
  for (let i = 0; i < pos.count; i += 3) {
    triangles.push(`<triangle v1="${i}" v2="${i + 1}" v3="${i + 2}"/>`)
  }

  geo.dispose()
  return `<vertices>\n${vertices.join('\n')}\n</vertices>\n<triangles>\n${triangles.join('\n')}\n</triangles>`
}

function orientStickerRoot(sticker: Sticker): THREE.Matrix4 {
  const z = new THREE.Vector3(...sticker.normal).normalize()
  const up = Math.abs(z.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)
  const x = new THREE.Vector3().crossVectors(up, z).normalize()
  const y = new THREE.Vector3().crossVectors(z, x).normalize()
  const basis = new THREE.Matrix4().makeBasis(x, y, z)
  const spin = new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(0, 0, 1), sticker.rotation)
  const m = new THREE.Matrix4()
    .makeTranslation(...sticker.position)
    .multiply(basis)
    .multiply(spin)
  return m
}

async function buildStickerGeometriesByMix(
  sticker: Sticker,
  mixes: FilamentMix[],
): Promise<Map<number, THREE.BufferGeometry>> {
  const result = new Map<number, THREE.BufferGeometry>()
  if (mixes.length === 0) return result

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

  let indices: Int16Array
  if (usesColor) {
    indices = await quantizeStickerToPalette(
      sticker.imageDataUrl,
      mixes.map((m) => matchColorHex(m)),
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
    if (!ctx) return result
    ctx.drawImage(img, 0, 0, gridW, gridH)
    const { data } = ctx.getImageData(0, 0, gridW, gridH)
    for (let i = 0; i < indices.length; i++) {
      if (data[i * 4 + 3] < 24) indices[i] = -1
    }
  }

  const cellW = sticker.width / gridW
  const cellH = sticker.height / gridH
  const byMix = new Map<number, THREE.BufferGeometry[]>()
  const world = orientStickerRoot(sticker)

  for (let gy = 0; gy < gridH; gy++) {
    for (let gx = 0; gx < gridW; gx++) {
      const idx = indices[gy * gridW + gx]
      if (idx < 0) continue
      const lx = (gx + 0.5) / gridW - 0.5
      const ly = 0.5 - (gy + 0.5) / gridH
      const box = new THREE.BoxGeometry(cellW * 0.98, cellH * 0.98, depth)
      box.translate(lx * sticker.width, ly * sticker.height, offset)
      box.applyMatrix4(world)
      const list = byMix.get(idx) ?? []
      list.push(box)
      byMix.set(idx, list)
    }
  }

  for (const [mi, geoms] of byMix) {
    const merged = mergeGeometries(geoms, false)
    for (const g of geoms) g.dispose()
    if (merged) result.set(mi, merged)
  }

  return result
}

function mixSlotName(mix: FilamentMix, filaments: Filament[]): string {
  if (mix.isPure) {
    const f = filaments[mix.components[0].filamentIndex]
    return f?.name ?? `Filament ${mix.components[0].filamentIndex + 1}`
  }
  return (
    'Mix ' +
    mix.components
      .map((c) => {
        const f = filaments[c.filamentIndex]
        const pct = Math.round(c.ratio * 100)
        return `${f?.name ?? c.filamentIndex + 1} ${pct}%`
      })
      .join(' + ')
  )
}

/**
 * Build project_settings with physical + mixed filaments.
 * Orca Slicer and Bambu Studio share this per-slot mix schema
 * (filament_is_mixed / filament_mixed_components / ratios).
 */
function buildProjectSettings(
  filaments: Filament[],
  exportSlots: FilamentMix[],
  slicer: SlicerTarget,
): Record<string, unknown> {
  const n = exportSlots.length
  const filament_colour = exportSlots.map((m) => m.color)
  const filament_is_mixed = exportSlots.map((m) => (m.isPure ? '0' : '1'))
  const filament_mixed_components = exportSlots.map((m) =>
    m.isPure ? '' : m.components.map((c) => String(c.filamentIndex + 1)).join(','),
  )
  const filament_mixed_sublayer_ratios = exportSlots.map((m) => {
    if (m.isPure) return ''
    const ratios = m.components.map((c) => c.ratio)
    // Ensure sum is exactly 1.0 at 4 decimals
    const rounded = ratios.map((r) => Math.round(r * 10000) / 10000)
    const drift = 1 - rounded.reduce((a, b) => a + b, 0)
    rounded[rounded.length - 1] =
      Math.round((rounded[rounded.length - 1] + drift) * 10000) / 10000
    return rounded.map((r) => r.toFixed(4)).join(',')
  })

  const zeros = () => Array.from({ length: n }, () => '0')
  const empties = () => Array.from({ length: n }, () => '')

  return {
    // Orca uses semver; Bambu accepts the same project JSON shape
    version: slicer === 'orca' ? '2.3.5' : '02.07.01.62',
    from: 'project',
    filament_colour,
    filament_type: Array.from({ length: n }, () => 'PLA'),
    filament_settings_id: Array.from({ length: n }, () => 'Generic PLA'),
    filament_is_mixed,
    filament_mixed_components,
    filament_mixed_sublayer_ratios,
    filament_mixed_gradient: zeros(),
    filament_mixed_gradient_curve: empties(),
    filament_mixed_gradient_per_part: zeros(),
    filament_mixed_gradient_range: empties(),
    filament_vendor: Array.from({ length: n }, () => 'Generic'),
    stick_stl_physical_filaments: filaments.map((f) => ({
      name: f.name,
      color: f.color,
      td: f.td ?? null,
    })),
    stick_stl_slicer_target: slicer,
  }
}

function withObjectFilamentMeta(
  settings: Record<string, unknown>,
  objectFilament: Filament,
  objectFilamentIndex: number,
): Record<string, unknown> {
  return {
    ...settings,
    stick_stl_object_filament: {
      index: objectFilamentIndex + 1,
      id: objectFilament.id,
      name: objectFilament.name,
      color: objectFilament.color,
      td: objectFilament.td ?? null,
    },
  }
}

function buildModelSettings(
  parts: { objectId: number; name: string; extruder: number }[],
): string {
  const objects = parts
    .map(
      (p) => `  <object id="${p.objectId}">
    <metadata key="name" value="${escapeXml(p.name)}"/>
    <metadata key="extruder" value="${p.extruder}"/>
    <metadata key="subtype" value="normal_part"/>
  </object>`,
    )
    .join('\n')

  return `<?xml version="1.0" encoding="UTF-8"?>
<config>
${objects}
</config>
`
}

function build3dModel(
  objects: { id: number; name: string; meshXml: string }[],
  slicer: SlicerTarget,
): string {
  const resources = objects
    .map(
      (o) => `  <object id="${o.id}" type="model" name="${escapeXml(o.name)}">
    <mesh>
${o.meshXml}
    </mesh>
  </object>`,
    )
    .join('\n')

  const build = objects.map((o) => `  <item objectid="${o.id}"/>`).join('\n')

  // Orca is a Bambu Studio fork; both read the bbs 3MF path. Tag Application
  // so the chosen slicer treats the file as its own project (loads filament
  // colors + mix slots instead of "geometry only").
  const appMeta =
    slicer === 'orca'
      ? `  <metadata name="Application">OrcaSlicer-2.3.5</metadata>
  <metadata name="OrcaSlicer">2.3.5</metadata>
  <metadata name="BambuStudio:3mfVersion">1</metadata>`
      : `  <metadata name="Application">BambuStudio-02.07.01.62</metadata>
  <metadata name="BambuStudio:3mfVersion">1</metadata>`

  return `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US"
  xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"
  xmlns:BambuStudio="http://schemas.bambulab.com/package/2021">
${appMeta}
  <metadata name="Generator">Stick-STL</metadata>
  <resources>
${resources}
  </resources>
  <build>
${build}
  </build>
</model>
`
}

/**
 * Resolve the export filament/mix slot list used across all stickers.
 * Physical filaments always occupy the first slots; used mixes follow.
 * Mixed-filament supports physical+blends ≤ 16 in Bambu/Orca — we still emit
 * more when needed (as regular colored slots for overflows).
 */
export async function resolveExportMixSlots(
  filaments: Filament[],
  stickers: Sticker[],
  maxColorsPerSticker: number,
  objectFilament?: Filament | null,
): Promise<FilamentMix[]> {
  const thicknessMm =
    stickers.length > 0
      ? stickers.reduce((s, st) => s + st.shellMm, 0) / stickers.length
      : 0.2
  const fullPalette = buildFilamentMixPalette(filaments, 32, {
    objectFilament,
    thicknessMm,
  })
  if (fullPalette.length === 0) return []

  const usedIds = new Set<string>()
  // Always keep physical filaments
  for (const m of fullPalette) {
    if (m.isPure) usedIds.add(m.id)
  }

  for (const sticker of stickers) {
    const k = Math.min(Math.max(sticker.maxColors, filaments.length), maxColorsPerSticker, 32)
    const stickerPalette = buildFilamentMixPalette(filaments, 32, {
      objectFilament,
      thicknessMm: sticker.shellMm,
    })
    const selected = await selectMixesForImage(sticker.imageDataUrl, stickerPalette, k)
    for (const m of selected) usedIds.add(m.id)
  }

  const pures = fullPalette.filter((m) => m.isPure)
  const mixes = fullPalette.filter((m) => !m.isPure && usedIds.has(m.id))
  return [...pures, ...mixes]
}

export async function exportPrintable3mf(options: {
  baseGeometry: THREE.BufferGeometry
  baseName: string
  stickers: Sticker[]
  filaments: Filament[]
  /** Filament assigned to the base object mesh (TD blending reference). */
  objectFilamentId?: string | null
  slicer?: SlicerTarget
  filename?: string
}): Promise<{
  slotCount: number
  mixCount: number
  warnedOver16: boolean
  slicer: SlicerTarget
  objectFilamentIndex: number
}> {
  const {
    baseGeometry,
    baseName,
    stickers,
    filaments,
    objectFilamentId = null,
    slicer = 'orca',
    filename = 'stick-stl.3mf',
  } = options

  if (filaments.length === 0) throw new Error('Add at least one filament')

  const objectFilamentIndex = Math.max(
    0,
    filaments.findIndex((f) => f.id === objectFilamentId),
  )
  const objectFilament = filaments[objectFilamentIndex] ?? filaments[0]

  const maxPerSticker = Math.max(...stickers.map((s) => s.maxColors), filaments.length)
  const exportSlots = await resolveExportMixSlots(
    filaments,
    stickers,
    maxPerSticker,
    objectFilament,
  )
  const warnedOver16 = exportSlots.length > 16

  // Map mix id → slot index in exportSlots
  const slotIndex = new Map(exportSlots.map((m, i) => [m.id, i]))

  type Part = {
    objectId: number
    name: string
    extruder: number
    meshXml: string
    geometry: THREE.BufferGeometry
  }
  const parts: Part[] = []
  let nextId = 1

  const baseGeo = baseGeometry.clone()
  parts.push({
    objectId: nextId++,
    name: baseName || 'Base',
    extruder: objectFilamentIndex + 1,
    meshXml: geometryToMeshXml(baseGeo),
    geometry: baseGeo,
  })

  for (const sticker of stickers) {
    const k = Math.min(Math.max(sticker.maxColors, filaments.length), 32)
    const fullPalette = buildFilamentMixPalette(filaments, 32, {
      objectFilament,
      thicknessMm: sticker.shellMm,
    })
    const selected = await selectMixesForImage(sticker.imageDataUrl, fullPalette, k)
    const geoms = await buildStickerGeometriesByMix(sticker, selected)

    for (const [localIdx, geo] of geoms) {
      const mix = selected[localIdx]
      if (!mix) {
        geo.dispose()
        continue
      }
      let si = slotIndex.get(mix.id)
      if (si == null) {
        // Shouldn't happen — append just in case
        si = exportSlots.length
        exportSlots.push(mix)
        slotIndex.set(mix.id, si)
      }
      parts.push({
        objectId: nextId++,
        name: `${sticker.name}_${mixSlotName(mix, filaments)}`,
        extruder: si + 1,
        meshXml: geometryToMeshXml(geo),
        geometry: geo,
      })
    }
  }

  const modelXml = build3dModel(
    parts.map((p) => ({ id: p.objectId, name: p.name, meshXml: p.meshXml })),
    slicer,
  )
  const modelSettings = buildModelSettings(
    parts.map((p) => ({ objectId: p.objectId, name: p.name, extruder: p.extruder })),
  )
  const projectSettings = JSON.stringify(
    withObjectFilamentMeta(
      buildProjectSettings(filaments, exportSlots, slicer),
      objectFilament,
      objectFilamentIndex,
    ),
    null,
    2,
  )

  const contentTypes = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
  <Default Extension="config" ContentType="application/octet-stream"/>
</Types>
`

  const rels = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>
`

  const zip = new JSZip()
  zip.file('[Content_Types].xml', contentTypes)
  zip.folder('_rels')?.file('.rels', rels)
  zip.folder('3D')?.file('3dmodel.model', modelXml)
  const meta = zip.folder('Metadata')
  meta?.file('model_settings.config', modelSettings)
  meta?.file('project_settings.config', projectSettings)

  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' })
  downloadBlob(blob, filename.endsWith('.3mf') ? filename : `${filename}.3mf`)

  for (const p of parts) p.geometry.dispose()

  return {
    slotCount: exportSlots.length,
    mixCount: exportSlots.filter((m) => !m.isPure).length,
    warnedOver16,
    slicer,
    objectFilamentIndex,
  }
}
