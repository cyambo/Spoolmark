import * as THREE from 'three'
import { zipSync, strToU8 } from 'fflate'
import type { Filament, Sticker } from '../types'
import { downloadBlob } from './download'
import { buildPrintableScene, disposePrintableScene, listMeshNames } from './printableScene'

export interface Model3mfObject {
  name: string
  color: string
  vertices: Array<[number, number, number]>
  triangles: Array<[number, number, number]>
}

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
</Types>
`

const RELS = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>
`

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function fmt(n: number): string {
  if (!Number.isFinite(n)) return '0'
  const rounded = Number(n.toFixed(6))
  return Object.is(rounded, -0) ? '0' : String(rounded)
}

export function toDisplayColor(hex: string): string {
  const h = hex.replace('#', '').trim().toUpperCase()
  const full =
    h.length === 3
      ? h
          .split('')
          .map((c) => c + c)
          .join('')
      : h.padStart(6, '0').slice(0, 6)
  return `#${full}FF`
}

function meshColor(mesh: THREE.Mesh): string {
  const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
  if (mat && 'color' in mat && mat.color instanceof THREE.Color) {
    return `#${mat.color.getHexString().toUpperCase()}`
  }
  return '#CCCCCC'
}

export function objectsFromScene(root: THREE.Object3D): Model3mfObject[] {
  root.updateMatrixWorld(true)
  const objects: Model3mfObject[] = []
  const vertex = new THREE.Vector3()

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return
    const pos = obj.geometry.getAttribute('position')
    if (!pos || pos.count < 3) return

    const vertices: Array<[number, number, number]> = []
    for (let i = 0; i < pos.count; i++) {
      vertex.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld)
      vertices.push([vertex.x, vertex.y, vertex.z])
    }

    const triangles: Array<[number, number, number]> = []
    const flip = obj.matrixWorld.determinant() < 0
    const index = obj.geometry.getIndex()
    if (index) {
      for (let i = 0; i < index.count; i += 3) {
        const a = index.getX(i)
        const b = index.getX(i + 1)
        const c = index.getX(i + 2)
        triangles.push(flip ? [a, c, b] : [a, b, c])
      }
    } else {
      for (let i = 0; i + 2 < pos.count; i += 3) {
        triangles.push(flip ? [i, i + 2, i + 1] : [i, i + 1, i + 2])
      }
    }

    if (triangles.length === 0) return
    objects.push({
      name: obj.name || `Mesh ${objects.length + 1}`,
      color: meshColor(obj),
      vertices,
      triangles,
    })
  })

  return objects
}

export function build3mfModelXml(objects: Model3mfObject[], title = 'Stick-STL'): string {
  const materials = objects
    .map((obj) => `      <base name="${escapeXml(obj.name)}" displaycolor="${toDisplayColor(obj.color)}"/>`)
    .join('\n')

  const resources = objects
    .map((obj, i) => {
      const verts = obj.vertices
        .map(([x, y, z]) => `          <vertex x="${fmt(x)}" y="${fmt(y)}" z="${fmt(z)}"/>`)
        .join('\n')
      const tris = obj.triangles
        .map(([v1, v2, v3]) => `          <triangle v1="${v1}" v2="${v2}" v3="${v3}"/>`)
        .join('\n')
      return `    <object id="${i + 2}" name="${escapeXml(obj.name)}" type="model" pid="1" pindex="${i}">
      <mesh>
        <vertices>
${verts}
        </vertices>
        <triangles>
${tris}
        </triangles>
      </mesh>
    </object>`
    })
    .join('\n')

  const buildItems = objects.map((_, i) => `    <item objectid="${i + 2}"/>`).join('\n')

  return `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <metadata name="Application">Stick-STL</metadata>
  <metadata name="Title">${escapeXml(title)}</metadata>
  <resources>
    <basematerials id="1">
${materials}
    </basematerials>
${resources}
  </resources>
  <build>
${buildItems}
  </build>
</model>
`
}

export function build3mfArchive(objects: Model3mfObject[], title = 'Stick-STL'): Uint8Array {
  if (objects.length === 0) throw new Error('3MF export produced no printable objects')
  const model = build3mfModelXml(objects, title)
  return zipSync(
    {
      '[Content_Types].xml': strToU8(CONTENT_TYPES),
      '_rels/.rels': strToU8(RELS),
      '3D/3dmodel.model': strToU8(model),
    },
    { level: 6 },
  )
}

export function serializePrintable3mf(root: THREE.Object3D, title = 'Stick-STL'): Uint8Array {
  return build3mfArchive(objectsFromScene(root), title)
}

export async function exportPrintable3mf(options: {
  baseGeometry: THREE.BufferGeometry
  baseColor: string
  baseName: string
  stickers: Sticker[]
  filaments: Filament[]
  filename?: string
}): Promise<{ objectCount: number; names: string[]; byteLength: number }> {
  const { filename = 'stick-stl.3mf', ...sceneOptions } = options
  const title = (filename.endsWith('.3mf') ? filename.slice(0, -4) : filename) || 'Stick-STL'

  const root = await buildPrintableScene(sceneOptions)
  try {
    const bytes = serializePrintable3mf(root, title)
    const payload = new Uint8Array(bytes.byteLength)
    payload.set(bytes)
    downloadBlob(
      new Blob([payload], { type: 'model/3mf' }),
      filename.endsWith('.3mf') ? filename : `${filename}.3mf`,
    )
    const names = listMeshNames(root)
    return { objectCount: names.length, names, byteLength: bytes.byteLength }
  } finally {
    disposePrintableScene(root)
  }
}
