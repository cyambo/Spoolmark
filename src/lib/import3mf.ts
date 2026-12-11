import * as THREE from 'three'
import { strFromU8, unzipSync } from 'fflate'

/**
 * Minimal 3MF reader: core spec meshes, components, build items and their
 * transforms, the unit attribute, and Production-extension `p:path` references
 * to other model parts (how Bambu Studio / Orca split objects into
 * `3D/Objects/*.model`). Everything printable in the build is flattened into
 * one triangle soup in millimetres, the same space STL files load into.
 *
 * Written without DOMParser so it runs in tests under Node as well as in the
 * browser.
 */

const UNIT_TO_MM: Record<string, number> = {
  micron: 0.001,
  millimeter: 1,
  centimeter: 10,
  inch: 25.4,
  foot: 304.8,
  meter: 1000,
}

const MODEL_REL_TYPE = 'http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel'

type Mesh = { vertices: number[]; triangles: number[] }
type Component = { objectId: string; path: string | null; transform: THREE.Matrix4 }
type ObjectDef = {
  type: string
  mesh: Mesh | null
  components: Component[]
}
type ModelDoc = {
  unitScale: number
  objects: Map<string, ObjectDef>
  build: Component[]
}

const TAG_RE = /<(\/?)\s*([A-Za-z_][\w.-]*(?::[A-Za-z_][\w.-]*)?)((?:\s+[^\s=>/]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g
const ATTR_RE = /([^\s=>/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g

function localName(qname: string): string {
  const i = qname.indexOf(':')
  return i < 0 ? qname : qname.slice(i + 1)
}

/** Attributes keyed by local name (namespace prefix dropped). */
function parseAttrs(src: string): Record<string, string> {
  const out: Record<string, string> = {}
  ATTR_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = ATTR_RE.exec(src))) {
    out[localName(m[1])] = decodeEntities(m[2] ?? m[3] ?? '')
  }
  return out
}

function decodeEntities(s: string): string {
  if (s.indexOf('&') < 0) return s
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&amp;/g, '&')
}

/** 3MF transform "m00 m01 m02 m10 m11 m12 m20 m21 m22 m30 m31 m32" (row vectors). */
export function parse3mfTransform(value: string | undefined): THREE.Matrix4 {
  const m = new THREE.Matrix4()
  if (!value) return m
  const n = value.trim().split(/\s+/).map(Number)
  if (n.length !== 12 || n.some((v) => !Number.isFinite(v))) return m
  // Point p' = p · M with p a row vector, so the column-vector matrix is Mᵀ.
  m.set(n[0], n[3], n[6], n[9], n[1], n[4], n[7], n[10], n[2], n[5], n[8], n[11], 0, 0, 0, 1)
  return m
}

function parseModelXml(xml: string): ModelDoc {
  const doc: ModelDoc = { unitScale: 1, objects: new Map(), build: [] }
  let current: { id: string; def: ObjectDef } | null = null
  let inBuild = false
  TAG_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = TAG_RE.exec(xml))) {
    const closing = m[1] === '/'
    const name = localName(m[2])
    if (closing) {
      if (name === 'object') current = null
      else if (name === 'build') inBuild = false
      continue
    }
    switch (name) {
      case 'model': {
        const a = parseAttrs(m[3])
        if (a.unit) doc.unitScale = UNIT_TO_MM[a.unit.toLowerCase()] ?? 1
        break
      }
      case 'object': {
        const a = parseAttrs(m[3])
        const def: ObjectDef = { type: a.type ?? 'model', mesh: null, components: [] }
        if (a.id != null) doc.objects.set(a.id, def)
        current = m[4] === '/' ? null : { id: a.id ?? '', def }
        break
      }
      case 'mesh':
        if (current) current.def.mesh = { vertices: [], triangles: [] }
        break
      case 'vertex': {
        const mesh = current?.def.mesh
        if (!mesh) break
        const a = parseAttrs(m[3])
        mesh.vertices.push(Number(a.x), Number(a.y), Number(a.z))
        break
      }
      case 'triangle': {
        const mesh = current?.def.mesh
        if (!mesh) break
        const a = parseAttrs(m[3])
        mesh.triangles.push(Number(a.v1), Number(a.v2), Number(a.v3))
        break
      }
      case 'component': {
        if (!current) break
        const a = parseAttrs(m[3])
        if (a.objectid == null) break
        current.def.components.push({
          objectId: a.objectid,
          path: a.path ?? null,
          transform: parse3mfTransform(a.transform),
        })
        break
      }
      case 'build':
        inBuild = m[4] !== '/'
        break
      case 'item': {
        if (!inBuild) break
        const a = parseAttrs(m[3])
        if (a.objectid == null) break
        if (a.printable === '0' || a.printable === 'false') break
        doc.build.push({
          objectId: a.objectid,
          path: a.path ?? null,
          transform: parse3mfTransform(a.transform),
        })
        break
      }
    }
  }
  return doc
}

function normalizePartPath(path: string): string {
  return path.replace(/^\/+/, '')
}

function findRootModelPath(files: Record<string, Uint8Array>): string {
  const rels = files['_rels/.rels']
  if (rels) {
    const xml = strFromU8(rels)
    TAG_RE.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = TAG_RE.exec(xml))) {
      if (localName(m[2]) !== 'Relationship') continue
      const a = parseAttrs(m[3])
      if (a.Type === MODEL_REL_TYPE && a.Target) {
        const target = normalizePartPath(a.Target)
        if (files[target]) return target
      }
    }
  }
  if (files['3D/3dmodel.model']) return '3D/3dmodel.model'
  const any = Object.keys(files).find((k) => k.toLowerCase().endsWith('.model'))
  if (!any) throw new Error('3MF has no 3D model part')
  return any
}

/**
 * Read a 3MF package into one BufferGeometry (non-indexed positions, mm).
 * Throws when the package holds no printable triangles.
 */
export function parse3mf(data: ArrayBuffer | Uint8Array): THREE.BufferGeometry {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(bytes, {
      // Thumbnails, textures and slicer configs are not needed for geometry.
      filter: (f) => f.name.toLowerCase().endsWith('.model') || f.name === '_rels/.rels',
    })
  } catch {
    throw new Error('Not a valid 3MF (zip) file')
  }
  const rootPath = findRootModelPath(files)

  const docs = new Map<string, ModelDoc>()
  const docFor = (path: string): ModelDoc => {
    const key = normalizePartPath(path)
    let doc = docs.get(key)
    if (!doc) {
      const raw = files[key]
      if (!raw) throw new Error(`3MF references a missing part: /${key}`)
      doc = parseModelXml(strFromU8(raw))
      docs.set(key, doc)
    }
    return doc
  }

  const root = docFor(rootPath)
  const out: number[] = []
  const p = new THREE.Vector3()
  const unitFix = new THREE.Matrix4().makeScale(root.unitScale, root.unitScale, root.unitScale)

  const emit = (path: string, objectId: string, world: THREE.Matrix4, depth: number) => {
    if (depth > 32) throw new Error('3MF component nesting is too deep (cycle?)')
    const doc = docFor(path)
    const obj = doc.objects.get(objectId)
    if (!obj) throw new Error(`3MF build references missing object ${objectId}`)
    // Support and other non-model objects are not part of what is printed.
    if (obj.type === 'support' || obj.type === 'other') return
    if (obj.mesh) {
      // Sub-part files may declare their own unit; rescale relative to root.
      const rel = doc.unitScale / root.unitScale
      const v = obj.mesh.vertices
      const t = obj.mesh.triangles
      const nv = v.length / 3
      for (let i = 0; i < t.length; i++) {
        const vi = t[i]
        if (!(vi >= 0 && vi < nv)) throw new Error('3MF triangle references a missing vertex')
        p.set(v[vi * 3] * rel, v[vi * 3 + 1] * rel, v[vi * 3 + 2] * rel).applyMatrix4(world)
        out.push(p.x, p.y, p.z)
      }
    }
    for (const c of obj.components) {
      const child = new THREE.Matrix4().multiplyMatrices(world, c.transform)
      emit(c.path ?? path, c.objectId, child, depth + 1)
    }
  }

  for (const item of root.build) {
    emit(item.path ?? rootPath, item.objectId, new THREE.Matrix4().multiplyMatrices(unitFix, item.transform), 0)
  }

  if (out.length === 0) throw new Error('3MF has no printable mesh in its build')
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(out, 3))
  return geometry
}
