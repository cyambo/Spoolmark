import * as THREE from 'three'
import JSZip from 'jszip'
import type { Filament, FilamentMix, SlicerTarget, Sticker } from '../types'
import { buildFilamentMixPalette, selectMixesForImage } from './color'
import { downloadBlob } from './exportGlb'
import { ensureManifoldGeometry } from './manifold'
import { buildMixPartsFromResolvedLayer } from './projectedStickers'
import { stickerMatchThicknessMm } from './stickerFrame'
import { resolveFilamentStack, type ResolvedStackLayer } from './stickerStack'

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

/** Normalize #RRGGBB for slicer configs. */
export function filamentColorHex(color: string): string {
  const c = color.trim()
  if (/^#[0-9A-Fa-f]{6}$/.test(c)) return c.toUpperCase()
  if (/^[0-9A-Fa-f]{6}$/.test(c)) return `#${c.toUpperCase()}`
  return '#CCCCCC'
}

/**
 * Build bbs project_settings with physical + mixed filaments (Orca / Bambu).
 */
function buildBbsProjectSettings(
  filaments: Filament[],
  exportSlots: FilamentMix[],
  slicer: 'orca' | 'bambu',
): Record<string, unknown> {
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
 * PrusaSlicer model config: per-object name + extruder (1-based).
 * Separate build items → separate ModelObjects (MMU-friendly after "load as separate").
 */
export function buildPrusaModelConfig(
  parts: { objectId: number; name: string; extruder: number }[],
): string {
  const objects = parts
    .map(
      (p) => `  <object id="${p.objectId}" instances_count="1">
    <metadata type="object" key="name" value="${escapeXml(p.name)}"/>
    <metadata type="object" key="extruder" value="${p.extruder}"/>
  </object>`,
    )
    .join('\n')

  return `<?xml version="1.0" encoding="UTF-8"?>
<config>
${objects}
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

  // Tag Application so the chosen slicer opens this as a project (filament /
  // extruder metadata) instead of silent geometry-only import.
  let appMeta: string
  let xmlnsExtra = ''
  if (slicer === 'prusa') {
    // Must appear early in 3dmodel.model for is_project_3mf() (first ~1KB).
    appMeta = `  <metadata name="Application">PrusaSlicer-2.9.2</metadata>`
  } else if (slicer === 'orca') {
    xmlnsExtra = `\n  xmlns:BambuStudio="http://schemas.bambulab.com/package/2021"`
    appMeta = `  <metadata name="Application">OrcaSlicer-2.3.5</metadata>
  <metadata name="OrcaSlicer">2.3.5</metadata>
  <metadata name="BambuStudio:3mfVersion">1</metadata>`
  } else {
    xmlnsExtra = `\n  xmlns:BambuStudio="http://schemas.bambulab.com/package/2021"`
    appMeta = `  <metadata name="Application">BambuStudio-02.07.01.62</metadata>
  <metadata name="BambuStudio:3mfVersion">1</metadata>`
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US"
  xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"${xmlnsExtra}>
${appMeta}
  <metadata name="Generator">Spoolmark</metadata>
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
  resolvedStack?: ResolvedStackLayer[],
): Promise<FilamentMix[]> {
  const thicknessMm =
    stickers.length > 0
      ? stickers.reduce((s, st) => s + stickerMatchThicknessMm(st), 0) / stickers.length
      : 0.4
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

  if (resolvedStack) {
    for (const layer of resolvedStack) {
      for (const m of layer.mixes) usedIds.add(m.id)
    }
  } else {
    for (const sticker of stickers) {
      const k = Math.min(Math.max(sticker.maxColors, filaments.length), maxColorsPerSticker, 32)
      const stickerPalette = buildFilamentMixPalette(filaments, 32, {
        objectFilament,
        thicknessMm: stickerMatchThicknessMm(sticker),
      })
      const selected = await selectMixesForImage(sticker.imageDataUrl, stickerPalette, k)
      for (const m of selected) usedIds.add(m.id)
    }
  }

  const byId = new Map(fullPalette.map((m) => [m.id, m]))
  if (resolvedStack) {
    for (const layer of resolvedStack) {
      for (const m of layer.mixes) byId.set(m.id, m)
    }
  }

  const pures = fullPalette.filter((m) => m.isPure)
  const mixes = [...byId.values()].filter((m) => !m.isPure && usedIds.has(m.id))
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
    filename = 'spoolmark.3mf',
  } = options

  if (filaments.length === 0) throw new Error('Add at least one filament')

  const objectFilamentIndex = Math.max(
    0,
    filaments.findIndex((f) => f.id === objectFilamentId),
  )
  const objectFilament = filaments[objectFilamentIndex] ?? filaments[0]

  // Bottom→top stack: TD/alpha compositing + offset-stack lifts for overlaps.
  const resolvedStack = await resolveFilamentStack({
    baseGeometry,
    stickers,
    filaments,
    objectFilament,
  })

  const maxPerSticker = Math.max(...stickers.map((s) => s.maxColors), filaments.length)
  const exportSlots = await resolveExportMixSlots(
    filaments,
    stickers,
    maxPerSticker,
    objectFilament,
    resolvedStack,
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

  const baseLabel = baseName || 'Base'
  const { geometry: baseGeo } = await ensureManifoldGeometry(baseGeometry, baseLabel)
  parts.push({
    objectId: nextId++,
    name: baseLabel,
    extruder: objectFilamentIndex + 1,
    meshXml: geometryToMeshXml(baseGeo),
    geometry: baseGeo,
  })

  for (let li = 0; li < resolvedStack.length; li++) {
    const layer = resolvedStack[li]
    const selected = layer.mixes
    const geoms = buildMixPartsFromResolvedLayer(layer, resolvedStack.slice(0, li))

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
      parts.push({
        objectId: nextId++,
        name: partName,
        extruder: si + 1,
        meshXml: geometryToMeshXml(solidGeo),
        geometry: solidGeo,
      })
    }
  }

  const partMeta = parts.map((p) => ({
    objectId: p.objectId,
    name: p.name,
    extruder: p.extruder,
  }))
  const modelXml = build3dModel(
    parts.map((p) => ({ id: p.objectId, name: p.name, meshXml: p.meshXml })),
    slicer,
  )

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

  const zip = new JSZip()
  zip.file('[Content_Types].xml', contentTypes)
  zip.folder('_rels')?.file('.rels', rels)
  zip.folder('3D')?.file('3dmodel.model', modelXml)
  const meta = zip.folder('Metadata')

  if (slicer === 'prusa') {
    // Prusa project path: model config + FullSpectrum solid colors.
    // Skip Slic3r_PE.config so user print/filament presets stay intact.
    meta?.file('Slic3r_PE_model.config', buildPrusaModelConfig(partMeta))
    meta?.file('Prusa_Slicer_full_spectrum.json', buildPrusaFullSpectrumJson(exportSlots))
    // Spoolmark breadcrumbs (ignored by Prusa; useful for debugging round-trips)
    meta?.file(
      'spoolmark_export.json',
      JSON.stringify(
        withObjectFilamentMeta(
          {
            stick_stl_slicer_target: 'prusa',
            stick_stl_physical_filaments: filaments.map((f) => ({
              name: f.name,
              color: f.color,
              td: f.td ?? null,
            })),
            stick_stl_export_slots: exportSlots.map((m, i) => ({
              slot: i + 1,
              id: m.id,
              color: m.color,
              isPure: m.isPure,
              name: mixSlotName(m, filaments),
            })),
            stick_stl_note:
              'Prusa v1: each mix is a solid extruder slot (recipe RGB). Open as project.',
          },
          objectFilament,
          objectFilamentIndex,
        ),
        null,
        2,
      ),
    )
  } else {
    const modelSettings = buildModelSettings(partMeta)
    const projectSettings = JSON.stringify(
      withObjectFilamentMeta(
        buildBbsProjectSettings(filaments, exportSlots, slicer),
        objectFilament,
        objectFilamentIndex,
      ),
      null,
      2,
    )
    meta?.file('model_settings.config', modelSettings)
    meta?.file('project_settings.config', projectSettings)
  }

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
