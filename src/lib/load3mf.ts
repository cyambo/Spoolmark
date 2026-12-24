import { strFromU8 } from 'fflate'
import { unzipLimited, ZIP_LIMITS, ZipRefusedError } from './zipLimits'

/**
 * Minimal 3MF reader: the printable mesh only. Spoolmark needs the shape, so
 * colors, materials, textures and slicer settings are ignored. What was
 * ignored is counted (painted triangles, color / texture data, filaments set
 * per part) so the import can say the model lost its colors.
 *
 * Handles what Printables / MakerWorld downloads and slicer projects contain:
 * - the root model named by `_rels/.rels` (falls back to 3D/3dmodel.model)
 * - objects with a <mesh>, and objects built from <component>s, including
 *   components in other model files (production extension `p:path`, used by
 *   Bambu Studio and OrcaSlicer)
 * - build item and component transforms, and the model's unit
 * - slicer volumes that are not part of the print: Bambu / Orca modifier,
 *   negative and support parts (Metadata/model_settings.config) and the same in
 *   PrusaSlicer projects (Metadata/Slic3r_PE_model.config)
 *
 * Every printable build item is merged into one mesh, in build coordinates.
 */

export type ThreeMfMesh = {
  /** Non-indexed triangles, 9 floats each, in millimeters. */
  positions: Float32Array
  /** Build items merged into the mesh. */
  itemCount: number
  /** Volumes left out because the slicer treats them as non-printing. */
  skippedVolumes: number
  /**
   * Imported triangles that carried slicer color painting (Bambu Studio /
   * OrcaSlicer `paint_color`, PrusaSlicer `mmu_segmentation`). Not imported.
   */
  paintedTriangles: number
  /** Distinct colors or materials (3MF color groups / base materials) on the imported mesh. Not imported. */
  colourCount: number
  /** The imported mesh used a 3MF texture. Not imported. */
  textured: boolean
  /** Distinct filaments the slicer project assigned to the printable parts. Merged into one. */
  filamentCount: number
}

/** 3MF transforms: 4×3, row-vector order (m00 m01 m02 m10 … m30 m31 m32). */
type Transform = Float64Array

const IDENTITY: Transform = new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0])

const UNIT_MM: Record<string, number> = {
  micron: 0.001,
  millimeter: 1,
  centimeter: 10,
  inch: 25.4,
  foot: 304.8,
  meter: 1000,
}

type Component = { objectId: string; path: string | null; transform: Transform }

type ModelObject = {
  id: string
  type: string
  vertices: number[] | null
  triangles: number[] | null
  /** Per triangle: 1 when it carries slicer paint. Only filled once one does. */
  painted: number[] | null
  /** Per triangle: its color property ("pid:index"), or null. Only filled once one has one. */
  colours: (string | null)[] | null
  /** Object-level color property ("pid:index"), the default for its triangles. */
  colour: string | null
  components: Component[]
}

type ModelFile = {
  unit: number
  objects: Map<string, ModelObject>
  /** Property resources by id: color (base materials, color groups) or texture. */
  properties: Map<string, 'color' | 'texture'>
  build: (Component & { printable: boolean })[]
}

function parseTransform(text: string | undefined): Transform {
  if (!text) return IDENTITY
  const n = text.trim().split(/\s+/).map(Number)
  if (n.length !== 12 || n.some((v) => !Number.isFinite(v))) return IDENTITY
  return new Float64Array(n)
}

/** `a` applied first, then `b`. */
function compose(a: Transform, b: Transform): Transform {
  const out = new Float64Array(12)
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 3; c++) {
      let v = r === 3 ? b[9 + c]! : 0
      for (let k = 0; k < 3; k++) v += a[r * 3 + k]! * b[k * 3 + c]!
      out[r * 3 + c] = v
    }
  }
  return out
}

const ATTR = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g

function attrs(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  ATTR.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = ATTR.exec(text))) out[m[1]!] = m[2] ?? m[3] ?? ''
  return out
}

/** Value of an attribute whatever namespace prefix it carries (p:path, path). */
function attrLocal(a: Record<string, string>, local: string): string | undefined {
  if (a[local] != null) return a[local]
  for (const key of Object.keys(a)) {
    if (key.endsWith(`:${local}`)) return a[key]
  }
  return undefined
}

function localName(tag: string): string {
  const i = tag.indexOf(':')
  return (i < 0 ? tag : tag.slice(i + 1)).toLowerCase()
}

// Comments and CDATA could hide tags; neither appears in real models often.
const STRIP = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>/g
const TAG = /<(\/?)([A-Za-z_][\w:.-]*)([^>]*?)(\/?)>/g
const NUM_ATTR = /\b(x|y|z|v1|v2|v3)\s*=\s*["']([^"']*)["']/g
/** A triangle with more than its corners: paint or a color property. */
const TRI_EXTRA = /paint_color|mmu_segmentation|\b(?:pid|p1)\s*=/

function parseModelXml(xml: string): ModelFile {
  const file: ModelFile = { unit: 1, objects: new Map(), properties: new Map(), build: [] }
  let object: ModelObject | null = null
  let inBuild = false
  const text = xml.replace(STRIP, '')
  TAG.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = TAG.exec(text))) {
    const closing = m[1] === '/'
    const name = localName(m[2]!)
    const body = m[3] ?? ''
    if (closing) {
      if (name === 'object') object = null
      else if (name === 'build') inBuild = false
      continue
    }
    switch (name) {
      case 'vertex': {
        if (!object?.vertices) break
        let x = 0
        let y = 0
        let z = 0
        NUM_ATTR.lastIndex = 0
        let a: RegExpExecArray | null
        while ((a = NUM_ATTR.exec(body))) {
          const v = Number(a[2])
          if (a[1] === 'x') x = v
          else if (a[1] === 'y') y = v
          else if (a[1] === 'z') z = v
        }
        object.vertices.push(x, y, z)
        break
      }
      case 'triangle': {
        if (!object?.triangles) break
        let v1 = -1
        let v2 = -1
        let v3 = -1
        NUM_ATTR.lastIndex = 0
        let a: RegExpExecArray | null
        while ((a = NUM_ATTR.exec(body))) {
          const v = Number(a[2])
          if (a[1] === 'v1') v1 = v
          else if (a[1] === 'v2') v2 = v
          else if (a[1] === 'v3') v3 = v
        }
        const index = object.triangles.length / 3
        object.triangles.push(v1, v2, v3)
        if (TRI_EXTRA.test(body)) {
          const ta = attrs(body)
          const paint = attrLocal(ta, 'paint_color') || attrLocal(ta, 'mmu_segmentation')
          if (paint) {
            object.painted ??= []
            object.painted[index] = 1
          }
          if (ta.pid != null || ta.p1 != null) {
            object.colours ??= []
            object.colours[index] =
              `${ta.pid ?? object.colour?.split(':')[0] ?? ''}:${ta.p1 ?? '0'}`
          }
        }
        break
      }
      case 'basematerials':
      case 'colorgroup':
      case 'texture2dgroup': {
        const id = attrs(body).id
        if (id != null) file.properties.set(id, name === 'texture2dgroup' ? 'texture' : 'color')
        break
      }
      case 'model': {
        const unit = attrs(body).unit?.toLowerCase()
        file.unit = (unit && UNIT_MM[unit]) || 1
        break
      }
      case 'object': {
        const a = attrs(body)
        object = {
          id: a.id ?? '',
          type: (a.type ?? 'model').toLowerCase(),
          vertices: null,
          triangles: null,
          painted: null,
          colours: null,
          colour: a.pid != null ? `${a.pid}:${a.pindex ?? '0'}` : null,
          components: [],
        }
        file.objects.set(object.id, object)
        if (m[4] === '/') object = null
        break
      }
      case 'mesh':
        if (object) {
          object.vertices = []
          object.triangles = []
        }
        break
      case 'component': {
        if (!object) break
        const a = attrs(body)
        object.components.push({
          objectId: a.objectid ?? '',
          path: attrLocal(a, 'path') ?? null,
          transform: parseTransform(a.transform),
        })
        break
      }
      case 'build':
        inBuild = m[4] !== '/'
        break
      case 'item': {
        if (!inBuild) break
        const a = attrs(body)
        file.build.push({
          objectId: a.objectid ?? '',
          path: attrLocal(a, 'path') ?? null,
          transform: parseTransform(a.transform),
          printable: a.printable !== '0' && a.printable?.toLowerCase() !== 'false',
        })
        break
      }
    }
  }
  return file
}

function normalizePath(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase()
}

function rootModelPath(files: Map<string, Uint8Array>): string | null {
  const rels = files.get('_rels/.rels')
  if (rels) {
    const xml = strFromU8(rels)
    const rel = /<Relationship\b([^>]*)>/gi
    let m: RegExpExecArray | null
    while ((m = rel.exec(xml))) {
      const a = attrs(m[1]!)
      if (a.Type?.toLowerCase().endsWith('/3dmodel') && a.Target) {
        const target = normalizePath(a.Target)
        if (files.has(target)) return target
      }
    }
  }
  if (files.has('3d/3dmodel.model')) return '3d/3dmodel.model'
  for (const key of files.keys()) if (key.endsWith('.model')) return key
  return null
}

/**
 * Bambu Studio / OrcaSlicer: volumes of each object that do not print
 * (modifiers, negative parts, support blockers / enforcers), as
 * "objectId:partId" — partId is the component's object id.
 */
function bambuSkippedParts(files: Map<string, Uint8Array>): Set<string> {
  const out = new Set<string>()
  const config = files.get('metadata/model_settings.config')
  if (!config) return out
  const xml = strFromU8(config)
  const tag = /<(\/?)(object|part)\b([^>]*?)(\/?)>/gi
  let objectId: string | null = null
  let m: RegExpExecArray | null
  while ((m = tag.exec(xml))) {
    const name = m[2]!.toLowerCase()
    if (m[1] === '/') {
      if (name === 'object') objectId = null
      continue
    }
    const a = attrs(m[3]!)
    if (name === 'object') {
      objectId = m[4] === '/' ? null : (a.id ?? null)
    } else if (objectId != null && a.id != null) {
      const subtype = (a.subtype ?? 'normal_part').toLowerCase()
      if (subtype !== 'normal_part') out.add(`${objectId}:${a.id}`)
    }
  }
  return out
}

/**
 * Filament (extruder) each printable part of a slicer project is set to, by
 * build object id. Bambu Studio / OrcaSlicer: Metadata/model_settings.config,
 * a part without its own extruder (or "0") uses its object's. PrusaSlicer:
 * Metadata/Slic3r_PE_model.config, the same for volumes.
 */
function partFilaments(files: Map<string, Uint8Array>): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>()
  const read = (
    file: string,
    partTag: string,
    isPrinting: (a: Record<string, string>, meta: Map<string, string>) => boolean,
  ) => {
    const config = files.get(file)
    if (!config) return
    const xml = strFromU8(config)
    const tag = new RegExp(`<(\\/?)(object|${partTag}|metadata)\\b([^>]*?)(\\/?)>`, 'gi')
    let object: {
      id: string
      extruder: string
      parts: { a: Record<string, string>; meta: Map<string, string> }[]
    } | null = null
    let part: { a: Record<string, string>; meta: Map<string, string> } | null = null
    let m: RegExpExecArray | null
    while ((m = tag.exec(xml))) {
      const name = m[2]!.toLowerCase()
      const closing = m[1] === '/'
      const a = closing ? {} : attrs(m[3]!)
      if (name === 'object') {
        if (!closing && m[4] !== '/' && a.id != null) {
          object = { id: a.id, extruder: '1', parts: [] }
          continue
        }
        if (object) {
          const set = new Set<string>()
          const printing = object.parts.filter((p) => isPrinting(p.a, p.meta))
          for (const p of printing) {
            const e = p.meta.get('extruder')
            set.add(e && e !== '0' ? e : object.extruder)
          }
          if (object.parts.length === 0) set.add(object.extruder)
          out.set(object.id, set)
        }
        object = null
        part = null
      } else if (name === partTag.toLowerCase()) {
        if (closing) part = null
        else if (object) {
          part = { a, meta: new Map() }
          object.parts.push(part)
          if (m[4] === '/') part = null
        }
      } else if (!closing && object && a.key) {
        const key = a.key.toLowerCase()
        if (part) part.meta.set(key, a.value ?? '')
        else if (key === 'extruder' && a.value && a.value !== '0') object.extruder = a.value
      }
    }
  }
  read(
    'metadata/model_settings.config',
    'part',
    (a) => (a.subtype ?? 'normal_part').toLowerCase() === 'normal_part',
  )
  read(
    'metadata/slic3r_pe_model.config',
    'volume',
    (_a, meta) =>
      meta.get('modifier') !== '1' && (meta.get('volume_type') ?? 'ModelPart') === 'ModelPart',
  )
  return out
}

/**
 * PrusaSlicer: each object is one mesh; its volumes are triangle ranges, and
 * non-printing ones are flagged in Slic3r_PE_model.config. Returns, per object
 * id, the triangle ranges to drop.
 */
function prusaSkippedRanges(files: Map<string, Uint8Array>): Map<string, [number, number][]> {
  const out = new Map<string, [number, number][]>()
  const config = files.get('metadata/slic3r_pe_model.config')
  if (!config) return out
  const xml = strFromU8(config)
  const tag = /<(\/?)(object|volume|metadata)\b([^>]*?)(\/?)>/gi
  let objectId: string | null = null
  let volume: { first: number; last: number; skip: boolean } | null = null
  let m: RegExpExecArray | null
  while ((m = tag.exec(xml))) {
    const name = m[2]!.toLowerCase()
    const closing = m[1] === '/'
    const a = closing ? {} : attrs(m[3]!)
    if (name === 'object') {
      objectId = closing || m[4] === '/' ? null : (a.id ?? null)
    } else if (name === 'volume') {
      if (closing) {
        if (volume?.skip && objectId != null) {
          const list = out.get(objectId) ?? []
          list.push([volume.first, volume.last])
          out.set(objectId, list)
        }
        volume = null
      } else {
        volume = { first: Number(a.firstid), last: Number(a.lastid), skip: false }
        if (!Number.isFinite(volume.first) || !Number.isFinite(volume.last)) volume = null
      }
    } else if (volume && a.type === 'volume') {
      const key = a.key?.toLowerCase()
      const value = a.value ?? ''
      if (key === 'modifier' && value === '1') volume.skip = true
      if (key === 'volume_type' && value !== 'ModelPart') volume.skip = true
    }
  }
  return out
}

export function parse3mf(bytes: Uint8Array): ThreeMfMesh {
  let entries: Record<string, Uint8Array>
  try {
    // Only XML parts matter: skip thumbnails, textures and G-code.
    entries = unzipLimited(bytes, (f) => /\.(model|rels|config)$/i.test(f.name), ZIP_LIMITS, normalizePath)
  } catch (e) {
    if (e instanceof ZipRefusedError) throw e
    throw new Error('Not a 3MF file (could not read the zip archive)')
  }
  const files = new Map<string, Uint8Array>()
  for (const [name, data] of Object.entries(entries)) files.set(normalizePath(name), data)

  const rootPath = rootModelPath(files)
  if (!rootPath) throw new Error('3MF has no 3D model part')

  const parsed = new Map<string, ModelFile | null>()
  const modelFile = (path: string): ModelFile | null => {
    if (parsed.has(path)) return parsed.get(path)!
    const data = files.get(path)
    const file = data ? parseModelXml(strFromU8(data)) : null
    parsed.set(path, file)
    return file
  }

  const root = modelFile(rootPath)!
  const unit = root.unit
  const skippedParts = bambuSkippedParts(files)
  const skippedRanges = prusaSkippedRanges(files)
  const filamentsByObject = partFilaments(files)

  const out: number[] = []
  let skippedVolumes = 0
  let paintedTriangles = 0
  let textured = false
  const colours = new Set<string>()
  const filaments = new Set<string>()

  const emit = (
    path: string,
    objectId: string,
    transform: Transform,
    depth: number,
    rootObjectId: string,
  ) => {
    if (depth > 16) return
    const file = modelFile(path)
    const object = file?.objects.get(objectId)
    if (!object) return
    // Support geometry and "other" objects aren't part of the printed shape.
    if (object.type === 'support' || object.type === 'solidsupport' || object.type === 'other') {
      return
    }
    for (const c of object.components) {
      const owner = depth === 0 ? objectId : rootObjectId
      if (skippedParts.has(`${owner}:${c.objectId}`)) {
        skippedVolumes++
        continue
      }
      const childPath = c.path ? normalizePath(c.path) : path
      emit(childPath, c.objectId, compose(c.transform, transform), depth + 1, owner)
    }
    const v = object.vertices
    const t = object.triangles
    if (!v || !t) return
    const drop = depth === 0 ? skippedRanges.get(objectId) : undefined
    if (drop) skippedVolumes += drop.length
    const vertexCount = v.length / 3
    const T = transform
    for (let i = 0; i + 2 < t.length; i += 3) {
      if (drop) {
        const tri = i / 3
        if (drop.some(([a, b]) => tri >= a && tri <= b)) continue
      }
      const a = t[i]!
      const b = t[i + 1]!
      const c = t[i + 2]!
      if (!(a >= 0 && b >= 0 && c >= 0 && a < vertexCount && b < vertexCount && c < vertexCount)) {
        continue
      }
      const tri = i / 3
      if (object.painted?.[tri]) paintedTriangles++
      const colour = object.colours?.[tri] ?? object.colour
      if (colour) {
        const kind = file!.properties.get(colour.split(':')[0]!)
        if (kind === 'texture') textured = true
        else if (kind === 'color') colours.add(`${path}#${colour}`)
      }
      for (const vi of [a, b, c]) {
        const x = v[vi * 3]!
        const y = v[vi * 3 + 1]!
        const z = v[vi * 3 + 2]!
        out.push(
          (x * T[0]! + y * T[3]! + z * T[6]! + T[9]!) * unit,
          (x * T[1]! + y * T[4]! + z * T[7]! + T[10]!) * unit,
          (x * T[2]! + y * T[5]! + z * T[8]! + T[11]!) * unit,
        )
      }
    }
  }

  let itemCount = 0
  for (const item of root.build) {
    if (!item.printable) continue
    const before = out.length
    emit(item.path ? normalizePath(item.path) : rootPath, item.objectId, item.transform, 0, item.objectId)
    if (out.length > before) {
      itemCount++
      for (const f of filamentsByObject.get(item.objectId) ?? []) filaments.add(f)
    }
  }

  if (out.length === 0) throw new Error('3MF has no printable mesh')
  return {
    positions: new Float32Array(out),
    itemCount,
    skippedVolumes,
    paintedTriangles,
    colourCount: colours.size,
    textured,
    filamentCount: Math.max(1, filaments.size),
  }
}

export type ThreeMfImportInfo = Omit<ThreeMfMesh, 'positions'>

/**
 * One line on what a 3MF import merged or left out, or null for a plain
 * single-object file. Lost colors come first: the model now shows (and
 * exports) in one color, which is easy to miss.
 */
export function describe3mfImport(info: ThreeMfImportInfo): string | null {
  const lost: string[] = []
  if (info.paintedTriangles > 0) lost.push('painting')
  if (info.colourCount > 1) lost.push(`${info.colourCount} colors`)
  if (info.textured) lost.push('texture')
  if (info.filamentCount > 1) lost.push(`parts on ${info.filamentCount} filaments`)
  const parts: string[] = []
  if (lost.length) {
    parts.push(`${joinList(lost)} not imported, so the model is one color and exports that way`)
  }
  if (info.itemCount > 1) parts.push(`merged ${info.itemCount} objects into one model`)
  if (info.skippedVolumes > 0) {
    parts.push(
      `left out ${info.skippedVolumes} modifier / negative volume${info.skippedVolumes === 1 ? '' : 's'}`,
    )
  }
  return parts.length ? `3MF: ${parts.join(', ')}` : null
}

function joinList(items: string[]): string {
  if (items.length < 2) return items.join('')
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}
