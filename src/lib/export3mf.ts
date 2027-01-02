import * as THREE from 'three'
import { objFiles, stlBytes } from './meshFiles'
import { livePaint, paintCode, paintMesh } from './modelPaint'
import { mixPercents } from './mixPercent'
import { strToU8, zipSync, type Zippable } from 'fflate'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { BbsSlicer, Filament, FilamentMix, SlicerTarget, Sticker, ModelDab } from '../types'
import { buildFilamentMixPalette, MIX_CANDIDATE_LIMIT } from './color'
import { downloadBlob } from './download'
import { disjointGeometries, ensureManifoldGeometry, prepareBasePart, unionManifoldGeometries } from './manifold'
import { buildMixPartsFromResolvedLayer, buildRiserFromResolvedLayer } from './projectedStickers'
import { printRotation, type Vec3 } from './printOrientation'
import { bbsPrinterSettings, bbsProcessSettings, bedCenter, type PrinterProfile } from './printerProfiles'
import { resolveFilamentStack, type ResolvedStackLayer } from './stickerStack'
import { slotFilamentInfo } from './slicerFilament'
import { PRINT_ALPHA_MIN } from './limits'
import { mixWeights } from './mixCadence'
import { DEFAULT_LAYER_HEIGHT_MM, mixPrintSettingsFor } from './mixLayers'

/** Characters XML 1.0 can't hold at all: a name from a file or a spool tag may. */
// eslint-disable-next-line no-control-regex
const NOT_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g

function escapeXml(s: string): string {
  return s
    .replace(NOT_XML, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** Indexed triangles for 3MF (shared vertices, so slicers see closed solids). */
function indexedTriangles(geometry: THREE.BufferGeometry): { positions: Float32Array; indices: Uint32Array } {
  const source = geometry.index ? geometry : mergeVertices(geometry, 1e-5)
  const pos = source.getAttribute('position')
  const positions = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) {
    positions[i * 3] = pos.getX(i)
    positions[i * 3 + 1] = pos.getY(i)
    positions[i * 3 + 2] = pos.getZ(i)
  }
  const index = source.getIndex()!
  const indices = new Uint32Array(index.count)
  for (let i = 0; i < index.count; i++) indices[i] = index.getX(i)
  if (source !== geometry) source.dispose()
  return { positions, indices }
}

function fmt(n: number): string {
  return Number.isFinite(n) ? n.toFixed(5).replace(/\.?0+$/, '') : '0'
}

/** Lines encoded together: enough to be quick, few enough to hold as strings. */
const XML_BATCH_LINES = 20_000

/**
 * One 3MF <mesh> body from several parts, as UTF-8 chunks, with per-part
 * triangle ranges. A model of a few million triangles is hundreds of megabytes
 * of XML: held as one string per line and then joined and copied, it ran a
 * browser tab so short of memory that the export never finished.
 */
function meshXml(
  parts: { positions: Float32Array; indices: Uint32Array; paint?: number[] }[],
  paintAttribute = 'paint_color',
): {
  chunks: Uint8Array[]
  ranges: { first: number; last: number }[]
} {
  const chunks: Uint8Array[] = []
  let lines: string[] = []
  const flush = () => {
    if (lines.length) chunks.push(strToU8(lines.join('')))
    lines = []
  }
  const line = (text: string) => {
    lines.push(text)
    if (lines.length >= XML_BATCH_LINES) flush()
  }
  const ranges: { first: number; last: number }[] = []

  line('<vertices>\n')
  for (const part of parts) {
    const p = part.positions
    for (let i = 0; i < p.length; i += 3) {
      line(`<vertex x="${fmt(p[i])}" y="${fmt(p[i + 1])}" z="${fmt(p[i + 2])}"/>\n`)
    }
  }
  line('</vertices>\n<triangles>\n')
  let vertexBase = 0
  let triangles = 0
  for (const part of parts) {
    const first = triangles
    const t = part.indices
    for (let i = 0; i < t.length; i += 3) {
      const slot = part.paint?.[i / 3]
      const color = slot ? ` ${paintAttribute}="${paintCode(slot)}"` : ''
      line(`<triangle v1="${t[i] + vertexBase}" v2="${t[i + 1] + vertexBase}" v3="${t[i + 2] + vertexBase}"${color}/>\n`)
      triangles++
    }
    ranges.push({ first, last: triangles - 1 })
    vertexBase += part.positions.length / 3
  }
  line('</triangles>')
  flush()
  return { chunks, ranges }
}

/** Stands in for mesh `i` in the model's XML. Names can't hold a NUL (NOT_XML). */
const meshMark = (i: number) => `\0${i}\0`

/** The model's XML as bytes, with each mesh's chunks where its mark is. */
function spliceMeshes(xml: string, meshes: Uint8Array[][]): Uint8Array {
  // Odd pieces are mesh numbers.
  const pieces = xml.split('\0').flatMap((piece, i) => (i % 2 ? meshes[Number(piece)]! : [strToU8(piece)]))
  const out = new Uint8Array(pieces.reduce((n, piece) => n + piece.length, 0))
  let at = 0
  for (const piece of pieces) {
    out.set(piece, at)
    at += piece.length
  }
  return out
}

const IDENTITY_4X4 = '1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1'

/** Translation that sits the parts on the bed (min Z = 0), centered in XY. */
function placementOffset(
  parts: { positions: Float32Array }[],
  center: [number, number],
): [number, number, number] {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (const { positions } of parts) {
    for (let i = 0; i < positions.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k], positions[i + k])
        max[k] = Math.max(max[k], positions[i + k])
      }
    }
  }
  const [cx, cy] = center
  return [cx - (min[0] + max[0]) / 2, cy - (min[1] + max[1]) / 2, -min[2]]
}

function mixSlotName(mix: FilamentMix, filaments: Filament[]): string {
  if (mix.isPure) {
    const f = filaments[mix.components[0].filamentIndex]
    return f?.name ?? `Filament ${mix.components[0].filamentIndex + 1}`
  }
  const percents = mixPercents(mix.components.map((c) => c.ratio))
  return (
    'Mix ' +
    mix.components
      .map((c, i) => {
        const f = filaments[c.filamentIndex]
        return `${f?.name ?? c.filamentIndex + 1} ${percents[i]}%`
      })
      .join(' + ')
  )
}

/** Normalize #RRGGBB for slicer configs. */
export function filamentColorHex(color: string): string {
  const c = color.trim()
  if (/^#[0-9A-Fa-f]{6}$/.test(c)) return c.toUpperCase()
  if (/^[0-9A-Fa-f]{6}$/.test(c)) return `#${c.toUpperCase()}`
  return '#CCCCCC'
}

/** Spoolmark's own record of a physical filament, kept in the 3MF. */
function physicalFilamentMeta(f: Filament) {
  return {
    name: f.name,
    color: f.color,
    td: f.td ?? null,
    material: f.material ?? null,
    brand: f.brand ?? null,
  }
}

/** Snapmaker Orca's version, as its 3MF `Application` tag and project settings name it. */
const SNAPMAKER_ORCA_VERSION = '2.4.2'

/**
 * Most filament slots each slicer takes, mixes included: Bambu Studio and
 * Orca's mixed slots stop at about 16; Snapmaker Orca numbers up to 64
 * filaments, physical and virtual together.
 */
export function slicerSlotLimit(slicer: SlicerTarget): number {
  return slicer === 'snapmaker' ? 64 : 16
}

/** A Snapmaker Orca layer pattern weight: small whole numbers in the ratios' proportion. */
/**
 * Snapmaker Orca's `mixed_filament_definitions`: one row per mix, `;` between
 * rows. Snapmaker Orca doesn't read the `filament_is_mixed` slots the Orca and
 * Bambu exports use. It lists only physical filaments and numbers its mixes
 * after them (the first mix of 4 filaments is filament 5), counting the
 * enabled rows here in order, so the export's slot order holds as long as
 * every row it writes is enabled.
 *
 * Rows are written the way Snapmaker Orca's own color match (MATCH mode,
 * `cm2`) writes them, so they open editable there: a two-filament mix is
 * component A, component B and B's percentage; three or more list every
 * component and its weight and alternate layer by layer (`m0`).
 *
 * Snapmaker Orca also adds every pair of physical filaments as a 50/50 mix
 * of its own. Those rows come first here, marked deleted: they're not ours,
 * a deleted row takes no number, and Snapmaker Orca keeps it deleted instead
 * of adding the pair back.
 */
export function buildSnapmakerMixedDefinitions(physicalCount: number, mixes: FilamentMix[]): string {
  const rows: string[] = []
  let stableId = 1
  const row = (fields: (string | number)[]) => rows.push(fields.join(','))
  const common = (custom: boolean, deleted: boolean) => [
    'xa0',
    'xb0',
    `d${deleted ? 1 : 0}`,
    `o${custom ? 0 : 1}`,
    `u${stableId++}`,
  ]
  for (let a = 1; a <= physicalCount; a++) {
    for (let b = a + 1; b <= physicalCount; b++) {
      row([a, b, 0, 0, 50, 0, 'g', 'w', 'm2', 'z0', ...common(false, true)])
    }
  }
  for (const mix of mixes) {
    const comps = mix.components.filter((c) => c.ratio > 0)
    const ids = comps.map((c) => c.filamentIndex + 1)
    const extended = ids.some((id) => id > 9)
    const encodedIds = ids.map(String).join(extended ? '/' : '')
    if (comps.length < 2) throw new Error('A Snapmaker Orca mix needs two filaments')
    if (comps.length === 2) {
      const percentB = Math.round((comps[1]!.ratio / (comps[0]!.ratio + comps[1]!.ratio)) * 100)
      row([ids[0]!, ids[1]!, 1, 1, percentB, 0, `g${encodedIds}`, 'w', 'm2', 'z0', ...common(true, false), 'cm2'])
    } else {
      const weights = mixWeights(comps.map((c) => c.ratio)).join('/')
      row([ids[0]!, ids[1]!, 1, 1, 50, 0, `g${encodedIds}`, `w${weights}`, 'm0', 'z0', ...common(true, false), 'cm2'])
    }
  }
  return rows.join(';')
}

/** The keys that select the printer's and the process preset. */
function presetSettings(
  printer: PrinterProfile,
  nozzleMm: number,
  filamentCount: number,
  slicer: BbsSlicer,
  layerHeightMm: number,
): Record<string, unknown> {
  const settings = bbsPrinterSettings(printer, nozzleMm, filamentCount)
  const process = bbsProcessSettings(printer, nozzleMm, slicer, layerHeightMm)
  const different = settings.different_settings_to_system as string[] | undefined
  if (different) different[0] = process.different
  return { ...settings, ...process.settings }
}

/**
 * Build bbs project_settings with physical + mixed filaments (Orca / Bambu),
 * or physical filaments + Snapmaker Orca's mix definitions.
 */
export function buildBbsProjectSettings(
  filaments: Filament[],
  exportSlots: FilamentMix[],
  slicer: BbsSlicer,
  printer: PrinterProfile | null = null,
  nozzleMm = 0.4,
  layerHeightMm = DEFAULT_LAYER_HEIGHT_MM,
): Record<string, unknown> {
  if (slicer === 'snapmaker') {
    return buildSnapmakerProjectSettings(filaments, exportSlots, printer, nozzleMm, layerHeightMm)
  }
  const n = exportSlots.length
  const filament_colour = exportSlots.map((m) => filamentColorHex(m.color))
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
  const info = slotFilamentInfo(exportSlots, filaments, slicer)

  return {
    // Orca uses semver; Bambu accepts the same project JSON shape
    version: slicer === 'orca' ? '2.3.5' : '02.07.01.62',
    from: 'project',
    filament_colour,
    filament_type: info.map((s) => s.type),
    filament_settings_id: info.map((s) => s.settingsId),
    filament_is_mixed,
    filament_mixed_components,
    filament_mixed_sublayer_ratios,
    filament_mixed_gradient: zeros(),
    filament_mixed_gradient_curve: empties(),
    filament_mixed_gradient_per_part: zeros(),
    filament_mixed_gradient_range: empties(),
    filament_vendor: info.map((s) => s.vendor),
    // Not an Orca or Bambu setting yet (OrcaSlicer PR #16759 proposed this
    // name). Slicers that don't know a key skip it without reading the value;
    // one that does parses a list, so it must be strings, one per slot.
    filament_transmission_distance: info.map((s) => s.td),
    spoolmark_physical_filaments: filaments.map(physicalFilamentMeta),
    spoolmark_slicer_target: slicer,
    ...(printer ? presetSettings(printer, nozzleMm, n, slicer, layerHeightMm) : {}),
  }
}

/**
 * Snapmaker Orca project_settings: the filament lists hold the physical
 * filaments only (the slot list starts with them, in order), and the mixes
 * after them go into `mixed_filament_definitions`.
 */
function buildSnapmakerProjectSettings(
  filaments: Filament[],
  exportSlots: FilamentMix[],
  printer: PrinterProfile | null,
  nozzleMm: number,
  layerHeightMm: number,
): Record<string, unknown> {
  const physical = exportSlots.slice(0, filaments.length)
  const mixes = exportSlots.slice(filaments.length)
  if (physical.some((m) => !m.isPure) || mixes.some((m) => m.isPure)) {
    throw new Error('Export slots must list the physical filaments first')
  }
  const info = slotFilamentInfo(physical, filaments, 'snapmaker')
  return {
    version: SNAPMAKER_ORCA_VERSION,
    from: 'project',
    filament_colour: physical.map((m) => filamentColorHex(m.color)),
    filament_type: info.map((s) => s.type),
    filament_settings_id: info.map((s) => s.settingsId),
    filament_vendor: info.map((s) => s.vendor),
    filament_transmission_distance: info.map((s) => s.td),
    mixed_filament_definitions: buildSnapmakerMixedDefinitions(physical.length, mixes),
    spoolmark_physical_filaments: filaments.map(physicalFilamentMeta),
    spoolmark_slicer_target: 'snapmaker',
    ...(printer ? presetSettings(printer, nozzleMm, physical.length, 'snapmaker', layerHeightMm) : {}),
  }
}

/**
 * Prusa FullSpectrum color list — v1 treats every export slot (including mixes)
 * as a solid physical extruder color. No virtual ColorMix rows yet.
 * Written to Metadata/Prusa_Slicer_full_spectrum.json so project open applies colors
 * without shipping a full Slic3r_PE.config (preserves user presets).
 */
export function buildPrusaFullSpectrumJson(exportSlots: FilamentMix[]): string {
  return JSON.stringify(
    {
      version: 1,
      physical_extruders: exportSlots.map((m, i) => ({
        id: i + 1,
        color: filamentColorHex(m.color),
      })),
      virtual_extruders: [] as unknown[],
    },
    null,
    2,
  )
}

/**
 * PrusaSlicer model config: ONE object whose single mesh is split into volumes
 * (parts) by triangle range, each with its own extruder.
 */
export function buildPrusaModelConfig(
  objectName: string,
  volumes: { name: string; extruder: number; firstTriangle: number; lastTriangle: number }[],
): string {
  const body = volumes
    .map(
      (v) => `  <volume firstid="${v.firstTriangle}" lastid="${v.lastTriangle}">
   <metadata type="volume" key="name" value="${escapeXml(v.name)}"/>
   <metadata type="volume" key="volume_type" value="ModelPart"/>
   <metadata type="volume" key="extruder" value="${v.extruder}"/>
   <metadata type="volume" key="matrix" value="${IDENTITY_4X4}"/>
  </volume>`,
    )
    .join('\n')

  return `<?xml version="1.0" encoding="UTF-8"?>
<config>
 <object id="1" instances_count="1">
  <metadata type="object" key="name" value="${escapeXml(objectName)}"/>
  <metadata type="object" key="extruder" value="${volumes[0]?.extruder ?? 1}"/>
${body}
 </object>
</config>
`
}

function withObjectFilamentMeta(
  settings: Record<string, unknown>,
  objectFilament: Filament,
  objectFilamentIndex: number,
): Record<string, unknown> {
  return {
    ...settings,
    spoolmark_object_filament: {
      index: objectFilamentIndex + 1,
      id: objectFilament.id,
      name: objectFilament.name,
      color: objectFilament.color,
      td: objectFilament.td ?? null,
    },
  }
}

/**
 * Bambu Studio / Orca model_settings: one object, one <part> per component
 * mesh (part id = component object id), each with its own extruder.
 */
export function buildBbsModelSettings(
  objectId: number,
  objectName: string,
  parts: { objectId: number; name: string; extruder: number }[],
): string {
  const body = parts
    .map(
      (p) => `    <part id="${p.objectId}" subtype="normal_part">
      <metadata key="name" value="${escapeXml(p.name)}"/>
      <metadata key="matrix" value="${IDENTITY_4X4}"/>
      <metadata key="extruder" value="${p.extruder}"/>
    </part>`,
    )
    .join('\n')

  return `<?xml version="1.0" encoding="UTF-8"?>
<config>
  <object id="${objectId}">
    <metadata key="name" value="${escapeXml(objectName)}"/>
    <metadata key="extruder" value="${parts[0]?.extruder ?? 1}"/>
${body}
  </object>
</config>
`
}

/** 3dmodel.model XML. `objects` are written in order; `buildItem` is the printed object. */
function build3dModel(
  objects: string[],
  buildItem: { objectId: number; offset: [number, number, number] },
  slicer: SlicerTarget,
): string {
  // Tag Application so the chosen slicer opens this as a project (filament /
  // extruder metadata) instead of silent geometry-only import.
  let appMeta: string
  let xmlnsExtra = ''
  if (slicer === 'prusa') {
    // Must appear early in 3dmodel.model for is_project_3mf() (first ~1KB).
    appMeta = `  <metadata name="Application">PrusaSlicer-2.9.2</metadata>
  <metadata name="slic3rpe:Version3mf">1</metadata>`
    xmlnsExtra = `\n  xmlns:slic3rpe="http://schemas.slic3r.org/3mf/2017/06"`
  } else if (slicer === 'orca') {
    xmlnsExtra = `\n  xmlns:BambuStudio="http://schemas.bambulab.com/package/2021"`
    appMeta = `  <metadata name="Application">OrcaSlicer-2.3.5</metadata>
  <metadata name="OrcaSlicer">2.3.5</metadata>
  <metadata name="BambuStudio:3mfVersion">1</metadata>`
  } else if (slicer === 'snapmaker') {
    // Snapmaker Orca reads a 3MF as its own project (filament and part
    // settings) only when Application starts with Snapmaker_Orca- or
    // BambuStudio-; it doesn't know OrcaSlicer-.
    xmlnsExtra = `\n  xmlns:BambuStudio="http://schemas.bambulab.com/package/2021"`
    appMeta = `  <metadata name="Application">Snapmaker_Orca-${SNAPMAKER_ORCA_VERSION}</metadata>
  <metadata name="BambuStudio:3mfVersion">1</metadata>`
  } else {
    xmlnsExtra = `\n  xmlns:BambuStudio="http://schemas.bambulab.com/package/2021"`
    appMeta = `  <metadata name="Application">BambuStudio-02.07.01.62</metadata>
  <metadata name="BambuStudio:3mfVersion">1</metadata>`
  }
  const [tx, ty, tz] = buildItem.offset

  return `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US"
  xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"${xmlnsExtra}>
${appMeta}
  <metadata name="Generator">Spoolmark</metadata>
  <resources>
${objects.join('\n')}
  </resources>
  <build>
    <item objectid="${buildItem.objectId}" transform="1 0 0 0 1 0 0 0 1 ${fmt(tx)} ${fmt(ty)} ${fmt(tz)}"/>
  </build>
</model>
`
}

export type ExportPart = {
  name: string
  /** 1-based extruder / filament slot. */
  extruder: number
  geometry: THREE.BufferGeometry
  /** Per triangle: the filament slot (1-based) painted on it; 0 = the part's own. */
  paint?: number[]
}

/**
 * Package parts as ONE printable object made of several parts (base + sticker
 * colors), in the layout the chosen slicer reads: components + model_settings
 * for Bambu/Orca, a single mesh split into volumes for PrusaSlicer.
 */
export function package3mf(options: {
  objectName: string
  parts: ExportPart[]
  slicer: SlicerTarget
  /** Printer whose bed the object is centered on; null for the slicer's default. */
  printer?: PrinterProfile | null
  /** Direction (file coordinates) turned to face up on the bed; null keeps the file's +Z. */
  printUp?: Vec3 | null
  /** Rotation on the bed, about the print's up (degrees). */
  printSpin?: number
  extraMetadata?: Record<string, string>
}): Uint8Array {
  const { objectName, parts, slicer } = options
  if (parts.length === 0) throw new Error('Nothing to export')
  const meshes = parts.map((p) => ({ ...indexedTriangles(p.geometry), paint: p.paint }))
  if (options.printUp || options.printSpin) {
    // A rotation keeps winding, so faces stay outward.
    const q = printRotation(options.printUp, options.printSpin)
    const v = new THREE.Vector3()
    for (const { positions } of meshes) {
      for (let i = 0; i < positions.length; i += 3) {
        v.set(positions[i]!, positions[i + 1]!, positions[i + 2]!).applyQuaternion(q)
        positions[i] = v.x
        positions[i + 1] = v.y
        positions[i + 2] = v.z
      }
    }
  }
  const offset = placementOffset(meshes, bedCenter(options.printer ?? null, slicer))

  const contentTypes = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
  <Default Extension="config" ContentType="application/octet-stream"/>
  <Default Extension="json" ContentType="application/json"/>
</Types>
`
  const rels = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>
`
  // fflate compresses synchronously in one pass. JSZip's async generator
  // yields to the event loop every 16 KB, which took minutes in a busy tab.
  const files: Zippable = {
    '[Content_Types].xml': strToU8(contentTypes),
    '_rels/.rels': strToU8(rels),
  }
  const addFile = (path: string, text: string) => {
    files[path] = strToU8(text)
  }
  const meta = { file: (name: string, text: string) => addFile(`Metadata/${name}`, text) }

  if (slicer === 'prusa') {
    const { chunks, ranges } = meshXml(meshes, 'slic3rpe:mmu_segmentation')
    const object = `  <object id="1" type="model" name="${escapeXml(objectName)}">
    <mesh>
${meshMark(0)}
    </mesh>
  </object>`
    files['3D/3dmodel.model'] = spliceMeshes(build3dModel([object], { objectId: 1, offset }, slicer), [chunks])
    meta.file(
      'Slic3r_PE_model.config',
      buildPrusaModelConfig(
        objectName,
        parts.map((p, i) => ({
          name: p.name,
          extruder: p.extruder,
          firstTriangle: ranges[i].first,
          lastTriangle: ranges[i].last,
        })),
      ),
    )
  } else {
    const bodies = meshes.map((m) => meshXml([m]).chunks)
    const objects = meshes.map((_, i) => {
      return `  <object id="${i + 1}" type="model" name="${escapeXml(parts[i].name)}">
    <mesh>
${meshMark(i)}
    </mesh>
  </object>`
    })
    const parentId = parts.length + 1
    const components = parts.map((_, i) => `      <component objectid="${i + 1}"/>`).join('\n')
    objects.push(`  <object id="${parentId}" type="model" name="${escapeXml(objectName)}">
    <components>
${components}
    </components>
  </object>`)
    files['3D/3dmodel.model'] = spliceMeshes(build3dModel(objects, { objectId: parentId, offset }, slicer), bodies)
    meta.file(
      'model_settings.config',
      buildBbsModelSettings(
        parentId,
        objectName,
        parts.map((p, i) => ({ objectId: i + 1, name: p.name, extruder: p.extruder })),
      ),
    )
  }

  for (const [name, text] of Object.entries(options.extraMetadata ?? {})) meta.file(name, text)
  // 4, not the usual 6: under half the time for a file a few percent larger.
  return zipSync(files, { level: 4 })
}

/**
 * The export's filament slots: every physical filament first, in order (so
 * filament i is slot i + 1), then each mix that some printed cell landed on,
 * in palette order. A selected mix that lost every cell to a closer one would
 * otherwise burn one of the ~16 mixed slots Bambu / Orca allow.
 */
export function resolveExportMixSlots(
  filaments: Filament[],
  resolvedStack: ResolvedStackLayer[],
  objectFilament?: Filament | null,
): FilamentMix[] {
  // Slot colors are the recipe color, which doesn't depend on thickness.
  const fullPalette = buildFilamentMixPalette(filaments, MIX_CANDIDATE_LIMIT, { objectFilament })
  if (fullPalette.length === 0) return []

  const usedIds = new Set<string>()
  for (const layer of resolvedStack) {
    for (const cell of layer.cells) {
      if (cell && cell.alpha >= PRINT_ALPHA_MIN) usedIds.add(layer.mixes[cell.mixIndex].id)
    }
  }

  // Palette order first; mixes only a layer has (pinned colors) after.
  const byId = new Map(fullPalette.map((m) => [m.id, m]))
  for (const layer of resolvedStack) {
    for (const m of layer.mixes) byId.set(m.id, m)
  }

  const pures = fullPalette.filter((m) => m.isPure)
  const mixes = [...byId.values()].filter((m) => !m.isPure && usedIds.has(m.id))
  return [...pures, ...mixes]
}

export { prepareBasePart }

export async function exportPrintable3mf(options: {
  baseGeometry: THREE.BufferGeometry
  baseName: string
  stickers: Sticker[]
  filaments: Filament[]
  /** Filament assigned to the base object mesh (TD blending reference). */
  objectFilamentId?: string | null
  /** Color painted on the model. */
  paint?: readonly ModelDab[]
  slicer?: SlicerTarget
  /** Printer to select in the slicer (Bambu/Orca) and center the model on. */
  printer?: PrinterProfile | null
  /** Nozzle for the printer preset (falls back to 0.4 where there is none). */
  nozzleMm?: number
  /** Direction (file coordinates) to print facing up; null keeps the file's +Z. */
  printUp?: Vec3 | null
  printSpin?: number
  /** Slicer layer height and sub-layers: the layer limit on mixes (Orca, Bambu). */
  layerHeightMm?: number
  mixSublayers?: boolean
  filename?: string
  /** Write each color as its own solid in a zip of STL or OBJ, not a 3MF. */
  meshes?: 'stl' | 'obj'
}): Promise<{
  slotCount: number
  mixCount: number
  overSlotLimit: boolean
  slicer: SlicerTarget
  objectFilamentIndex: number
  /** Why the uploaded model failed the watertight check; it was exported as-is. */
  baseNotWatertight: string | null
}> {
  const {
    baseGeometry,
    baseName,
    stickers,
    filaments,
    objectFilamentId = null,
    slicer = 'orca',
    printer = null,
    nozzleMm = 0.4,
    printUp = null,
    printSpin = 0,
    filename = 'spoolmark.3mf',
  } = options

  if (filaments.length === 0) throw new Error('Add at least one filament')

  const objectFilamentIndex = Math.max(
    0,
    filaments.findIndex((f) => f.id === objectFilamentId),
  )
  const objectFilament = filaments[objectFilamentIndex]

  // Bottom→top stack: TD/alpha compositing + offset-stack lifts for overlaps.
  const resolvedStack = await resolveFilamentStack({
    baseGeometry,
    stickers,
    filaments,
    objectFilament,
    print: mixPrintSettingsFor({
      slicerTarget: slicer,
      printUp: options.printUp,
      layerHeightMm: options.layerHeightMm ?? DEFAULT_LAYER_HEIGHT_MM,
      sublayers: options.mixSublayers ?? false,
    }),
  })

  const exportSlots = resolveExportMixSlots(filaments, resolvedStack, objectFilament)
  // Map mix id → slot index in exportSlots
  const slotIndex = new Map(exportSlots.map((m, i) => [m.id, i]))

  const parts: ExportPart[] = []
  const baseLabel = baseName || 'Base'
  const { geometry: baseGeo, notWatertight: baseNotWatertight } = await prepareBasePart(
    baseGeometry,
    baseLabel,
  )
  const painted = livePaint(options.paint, filaments)
  if (painted.length) {
    // The model's own slot needs no paint on it.
    const slots = new Map(filaments.map((f, i) => [f.id, i === objectFilamentIndex ? 0 : i + 1]))
    const mesh = paintMesh(baseGeo, painted)
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3))
    geometry.setIndex(new THREE.BufferAttribute(mesh.indices, 1))
    const paint = mesh.colors.map((id) => (id ? (slots.get(id) ?? 0) : 0))
    parts.push({ name: baseLabel, extruder: objectFilamentIndex + 1, geometry, paint })
  } else {
    parts.push({ name: baseLabel, extruder: objectFilamentIndex + 1, geometry: baseGeo })
  }

  // Level top: each sticker's riser, in the object filament. Before every
  // sticker part, so where a riser reaches over the edge of a sticker below
  // it, the sticker is the part the slicer keeps. A group's risers are one part.
  const risers = new Map<string, { name: string; solids: THREE.BufferGeometry[] }>()
  for (const layer of resolvedStack) {
    const geo = buildRiserFromResolvedLayer(layer)
    if (!geo) continue
    const name = `${layer.sticker.name}_riser`
    const { geometry: solid } = await ensureManifoldGeometry(geo, name)
    geo.dispose()
    const key = layer.sticker.groupId ?? layer.sticker.id
    const entry = risers.get(key)
    if (entry) entry.solids.push(solid)
    else risers.set(key, { name, solids: [solid] })
  }
  for (const { name, solids } of risers.values()) {
    const geometry = solids.length === 1 ? solids[0]! : await unionManifoldGeometries(solids, name)
    if (solids.length > 1) for (const g of solids) g.dispose()
    parts.push({ name, extruder: objectFilamentIndex + 1, geometry })
  }

  // A sticker group's copies print as one part per color: collect each
  // group's solids by color, in stack order, and join them at the end.
  const pending = new Map<string, { name: string; extruder: number; solids: THREE.BufferGeometry[] }>()
  for (let li = 0; li < resolvedStack.length; li++) {
    const layer = resolvedStack[li]
    const selected = layer.mixes
    const geoms = buildMixPartsFromResolvedLayer(layer)

    for (const [localIdx, geo] of geoms) {
      const mix = selected[localIdx]
      if (!mix) {
        geo.dispose()
        continue
      }
      let si = slotIndex.get(mix.id)
      if (si == null) {
        si = exportSlots.length
        exportSlots.push(mix)
        slotIndex.set(mix.id, si)
      }
      const partName = `${layer.sticker.name}_${mixSlotName(mix, filaments)}`
      const { geometry: solidGeo } = await ensureManifoldGeometry(geo, partName)
      geo.dispose()
      const key = `${layer.sticker.groupId ?? layer.sticker.id}|${mix.id}`
      const entry = pending.get(key)
      if (entry) entry.solids.push(solidGeo)
      else pending.set(key, { name: partName, extruder: si + 1, solids: [solidGeo] })
    }
  }
  for (const { name, extruder, solids } of pending.values()) {
    if (solids.length === 1) {
      parts.push({ name, extruder, geometry: solids[0]! })
      continue
    }
    const geometry = await unionManifoldGeometries(solids, name)
    for (const g of solids) g.dispose()
    parts.push({ name, extruder, geometry })
  }

  const overSlotLimit = exportSlots.length > slicerSlotLimit(slicer)
  const result = {
    slotCount: exportSlots.length,
    mixCount: exportSlots.filter((m) => !m.isPure).length,
    overSlotLimit,
    slicer,
    objectFilamentIndex,
    baseNotWatertight,
  }
  if (options.meshes) {
    const stem = filename.replace(/\.3mf$/i, '')
    const colors = exportSlots.map((m) => ({ name: mixSlotName(m, filaments), color: filamentColorHex(m.color) }))
    const bytes = await packageMeshes({ parts, colors, format: options.meshes, stem, printUp, printSpin })
    downloadBlob(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/zip' }), `${stem}-${options.meshes}.zip`)
    for (const p of parts) p.geometry.dispose()
    return result
  }
  const extraMetadata: Record<string, string> = {}
  if (slicer === 'prusa') {
    extraMetadata['Prusa_Slicer_full_spectrum.json'] = buildPrusaFullSpectrumJson(exportSlots)
    // Spoolmark breadcrumbs (ignored by Prusa; useful for debugging round-trips)
    extraMetadata['spoolmark_export.json'] = JSON.stringify(
      withObjectFilamentMeta(
        {
          spoolmark_slicer_target: 'prusa',
          spoolmark_printer: printer?.model ?? null,
          spoolmark_physical_filaments: filaments.map(physicalFilamentMeta),
          spoolmark_export_slots: exportSlots.map((m, i) => ({
            slot: i + 1,
            id: m.id,
            color: m.color,
            isPure: m.isPure,
            name: mixSlotName(m, filaments),
          })),
          spoolmark_note:
            'Prusa v1: each mix is a solid extruder slot (recipe RGB). Open as project.',
        },
        objectFilament,
        objectFilamentIndex,
      ),
      null,
      2,
    )
  } else {
    extraMetadata['project_settings.config'] = JSON.stringify(
      withObjectFilamentMeta(
        buildBbsProjectSettings(filaments, exportSlots, slicer, printer, nozzleMm, options.layerHeightMm),
        objectFilament,
        objectFilamentIndex,
      ),
      null,
      2,
    )
  }

  const bytes = package3mf({ objectName: baseLabel, parts, slicer, printer, printUp, printSpin, extraMetadata })
  const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'model/3mf' })
  downloadBlob(blob, filename.endsWith('.3mf') ? filename : `${filename}.3mf`)

  for (const p of parts) p.geometry.dispose()

  return result
}

/**
 * A zip with one solid per color that don't overlap, all in the same
 * coordinates, so a slicer loads them together as the parts of one object.
 * Paint on the model isn't carried.
 */
export async function packageMeshes(options: {
  /** In 3MF order: a later part wins where two overlap. */
  parts: readonly ExportPart[]
  /** Name and color of each filament slot, from slot 1. */
  colors: readonly { name: string; color: string }[]
  format: 'stl' | 'obj'
  stem: string
  printUp?: Vec3 | null
  printSpin?: number
}): Promise<Uint8Array> {
  const { parts, colors, format, stem } = options
  const solids = await disjointGeometries(parts.map((p) => p.geometry))
  const turn = options.printUp || options.printSpin ? printRotation(options.printUp ?? null, options.printSpin) : null
  const bySlot = new Map<number, number[]>()
  solids.forEach((geometry, i) => {
    if (!geometry) return
    if (turn) geometry.applyQuaternion(turn)
    const flat = geometry.index ? geometry.toNonIndexed() : geometry
    const slot = parts[i]!.extruder
    let list = bySlot.get(slot)
    if (!list) bySlot.set(slot, (list = []))
    for (const v of flat.getAttribute('position').array) list.push(v)
    flat.dispose()
    geometry.dispose()
  })
  const groups = [...bySlot]
    .sort((a, b) => a[0] - b[0])
    .map(([slot, list]) => ({
      name: colors[slot - 1]?.name ?? `slot ${slot}`,
      color: colors[slot - 1]?.color ?? '#CCCCCC',
      triangles: new Float32Array(list),
    }))
  const files: Zippable = {}
  if (format === 'stl') {
    groups.forEach((g, i) => {
      files[`${i + 1}_${g.name.replace(/[^\w.%-]+/g, '_')}.stl`] = stlBytes(g.triangles)
    })
  } else {
    const { obj, mtl } = objFiles(groups, `${stem}.mtl`)
    files[`${stem}.obj`] = strToU8(obj)
    files[`${stem}.mtl`] = strToU8(mtl)
  }
  return zipSync(files)
}
