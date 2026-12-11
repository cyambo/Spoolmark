import * as THREE from 'three'
import { strToU8, zipSync, type Zippable } from 'fflate'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Sticker } from '../types'
import { escapeXml, filamentColorHex, fmt, placementOffset } from './export3mf'
import { downloadBlob } from './exportGlb'
import { assertManifold, ensureManifoldGeometry } from './manifold'
import { buildProjectedTexturedShell } from './projectedStickers'

/**
 * Full-color 3MF for Standard mode: the base mesh with a display colour plus
 * one textured shell per sticker, using the 3MF Materials and Properties
 * extension (texture2d + texture2dgroup, per-corner UVs). Readers that skip
 * the extension still get every part as plain geometry.
 */

const MATERIAL_NS = 'http://schemas.microsoft.com/3dmanufacturing/material/2015/02'
const TEXTURE_REL_TYPE = 'http://schemas.microsoft.com/3dmanufacturing/2013/01/3dtexture'

export type ColorTexture = { bytes: Uint8Array; contentType: 'image/png' | 'image/jpeg' }

export type TexturedPart = {
  name: string
  /** Indexed or non-indexed geometry with a `uv` attribute (glTF orientation: v = 0 is the image top). */
  geometry: THREE.BufferGeometry
  texture: ColorTexture
}

/** Shared vertices by position, UVs kept per triangle corner (3MF stores them apart). */
function texturedMesh(geometry: THREE.BufferGeometry): {
  positions: number[]
  triangles: number[]
  uvs: number[]
  cornerUv: number[]
} {
  const pos = geometry.getAttribute('position')
  const uv = geometry.getAttribute('uv')
  if (!uv) throw new Error('Textured part has no UVs')
  const index = geometry.getIndex()
  const count = index ? index.count : pos.count
  const posKey = new Map<string, number>()
  const uvKey = new Map<string, number>()
  const positions: number[] = []
  const uvs: number[] = []
  const triangles: number[] = []
  const cornerUv: number[] = []
  const q = (n: number) => Math.round(n * 1e5)
  for (let c = 0; c < count; c++) {
    const i = index ? index.getX(c) : c
    const x = pos.getX(i)
    const y = pos.getY(i)
    const z = pos.getZ(i)
    const pk = `${q(x)},${q(y)},${q(z)}`
    let pi = posKey.get(pk)
    if (pi == null) {
      pi = positions.length / 3
      posKey.set(pk, pi)
      positions.push(x, y, z)
    }
    // 3MF puts the texture origin at the image's lower-left corner.
    const u = uv.getX(i)
    const v = 1 - uv.getY(i)
    const uk = `${q(u)},${q(v)}`
    let ui = uvKey.get(uk)
    if (ui == null) {
      ui = uvs.length / 2
      uvKey.set(uk, ui)
      uvs.push(u, v)
    }
    triangles.push(pi)
    cornerUv.push(ui)
  }
  // Welding can collapse sliver triangles to a repeated vertex; 3MF forbids that.
  const keptTris: number[] = []
  const keptUv: number[] = []
  for (let t = 0; t < triangles.length; t += 3) {
    const [a, b, c] = [triangles[t], triangles[t + 1], triangles[t + 2]]
    if (a === b || b === c || a === c) continue
    keptTris.push(a, b, c)
    keptUv.push(cornerUv[t], cornerUv[t + 1], cornerUv[t + 2])
  }
  return { positions, triangles: keptTris, uvs, cornerUv: keptUv }
}

function plainMesh(geometry: THREE.BufferGeometry): { positions: number[]; triangles: number[] } {
  const source = geometry.index ? geometry : mergeVertices(geometry, 1e-5)
  const pos = source.getAttribute('position')
  const positions: number[] = []
  for (let i = 0; i < pos.count; i++) positions.push(pos.getX(i), pos.getY(i), pos.getZ(i))
  const index = source.getIndex()!
  const triangles: number[] = []
  for (let i = 0; i < index.count; i++) triangles.push(index.getX(i))
  if (source !== geometry) source.dispose()
  return { positions, triangles }
}

function trianglesXml(t: number[]): string {
  const out: string[] = []
  for (let i = 0; i < t.length; i += 3) out.push(`<triangle v1="${t[i]}" v2="${t[i + 1]}" v3="${t[i + 2]}"/>`)
  return out.join('\n')
}

function verticesXml(p: number[]): string {
  const out: string[] = []
  for (let i = 0; i < p.length; i += 3) {
    out.push(`<vertex x="${fmt(p[i])}" y="${fmt(p[i + 1])}" z="${fmt(p[i + 2])}"/>`)
  }
  return out.join('\n')
}

/**
 * Build the full-color 3MF package bytes. The printed item is one object whose
 * components are the base and every sticker shell, so slicers open it as a
 * single multi-part object.
 */
export function packageColor3mf(options: {
  objectName: string
  base: { name: string; geometry: THREE.BufferGeometry; color: string }
  stickers: TexturedPart[]
}): Uint8Array {
  const { objectName, base, stickers } = options
  const baseMesh = plainMesh(base.geometry)
  const stickerMeshes = stickers.map((s) => texturedMesh(s.geometry))
  const offset = placementOffset(
    [baseMesh, ...stickerMeshes].map((m) => ({ positions: Float32Array.from(m.positions) })),
    'bambu',
  )

  const files: Zippable = {}
  const resources: string[] = []
  const textureRels: string[] = []
  let nextId = 1
  const id = () => nextId++

  const baseMaterialId = id()
  resources.push(`    <basematerials id="${baseMaterialId}">
      <base name="${escapeXml(base.name)}" displaycolor="${filamentColorHex(base.color)}FF"/>
    </basematerials>`)

  const componentIds: number[] = []
  const baseObjectId = id()
  resources.push(`    <object id="${baseObjectId}" type="model" name="${escapeXml(base.name)}" pid="${baseMaterialId}" pindex="0">
      <mesh>
        <vertices>
${verticesXml(baseMesh.positions)}
        </vertices>
        <triangles>
${trianglesXml(baseMesh.triangles)}
        </triangles>
      </mesh>
    </object>`)
  componentIds.push(baseObjectId)

  stickers.forEach((sticker, si) => {
    const mesh = stickerMeshes[si]
    if (mesh.triangles.length === 0) return
    const ext = sticker.texture.contentType === 'image/png' ? 'png' : 'jpg'
    const texPath = `3D/Textures/sticker_${si + 1}.${ext}`
    files[texPath] = sticker.texture.bytes
    textureRels.push(
      `  <Relationship Target="/${texPath}" Id="tex${si + 1}" Type="${TEXTURE_REL_TYPE}"/>`,
    )
    const texId = id()
    const groupId = id()
    const objectId = id()
    resources.push(
      `    <m:texture2d id="${texId}" path="/${texPath}" contenttype="${sticker.texture.contentType}" tilestyleu="clamp" tilestylev="clamp" filter="auto"/>`,
    )
    const coords: string[] = []
    for (let i = 0; i < mesh.uvs.length; i += 2) {
      coords.push(`<m:tex2coord u="${fmt(mesh.uvs[i])}" v="${fmt(mesh.uvs[i + 1])}"/>`)
    }
    resources.push(`    <m:texture2dgroup id="${groupId}" texid="${texId}">
${coords.join('\n')}
    </m:texture2dgroup>`)
    const tris: string[] = []
    const t = mesh.triangles
    const c = mesh.cornerUv
    for (let i = 0; i < t.length; i += 3) {
      tris.push(
        `<triangle v1="${t[i]}" v2="${t[i + 1]}" v3="${t[i + 2]}" pid="${groupId}" p1="${c[i]}" p2="${c[i + 1]}" p3="${c[i + 2]}"/>`,
      )
    }
    resources.push(`    <object id="${objectId}" type="model" name="${escapeXml(sticker.name)}" pid="${groupId}" pindex="${c[0] ?? 0}">
      <mesh>
        <vertices>
${verticesXml(mesh.positions)}
        </vertices>
        <triangles>
${tris.join('\n')}
        </triangles>
      </mesh>
    </object>`)
    componentIds.push(objectId)
  })

  const parentId = id()
  resources.push(`    <object id="${parentId}" type="model" name="${escapeXml(objectName)}">
      <components>
${componentIds.map((cid) => `        <component objectid="${cid}"/>`).join('\n')}
      </components>
    </object>`)

  const [tx, ty, tz] = offset
  const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US"
  xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"
  xmlns:m="${MATERIAL_NS}">
  <metadata name="Application">Spoolmark</metadata>
  <metadata name="Generator">Spoolmark</metadata>
  <metadata name="Title">${escapeXml(objectName)}</metadata>
  <resources>
${resources.join('\n')}
  </resources>
  <build>
    <item objectid="${parentId}" transform="1 0 0 0 1 0 0 0 1 ${fmt(tx)} ${fmt(ty)} ${fmt(tz)}"/>
  </build>
</model>
`
  files['[Content_Types].xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Default Extension="jpg" ContentType="image/jpeg"/>
</Types>
`)
  files['_rels/.rels'] = strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>
`)
  if (textureRels.length) {
    files['3D/_rels/3dmodel.model.rels'] = strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${textureRels.join('\n')}
</Relationships>
`)
  }
  files['3D/3dmodel.model'] = strToU8(model)
  // Textures are already compressed; storing them avoids a wasted deflate pass.
  for (const key of Object.keys(files)) {
    if (key.startsWith('3D/Textures/')) files[key] = [files[key] as Uint8Array, { level: 0 }]
  }
  return zipSync(files, { level: 6 })
}

function dataUrlBytes(dataUrl: string): { bytes: Uint8Array; mime: string } {
  const comma = dataUrl.indexOf(',')
  if (!dataUrl.startsWith('data:') || comma < 0) throw new Error('Sticker image is not a data URL')
  const header = dataUrl.slice(5, comma)
  const mime = header.split(';')[0].toLowerCase()
  const payload = dataUrl.slice(comma + 1)
  const binary = /;base64/i.test(header) ? atob(payload) : decodeURIComponent(payload)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return { bytes, mime }
}

/** Sticker image as PNG/JPEG bytes (3MF textures allow only those two). */
async function stickerTexture(imageDataUrl: string): Promise<ColorTexture> {
  const { bytes, mime } = dataUrlBytes(imageDataUrl)
  if (mime === 'image/png') return { bytes, contentType: 'image/png' }
  if (mime === 'image/jpeg' || mime === 'image/jpg') return { bytes, contentType: 'image/jpeg' }
  // WebP / SVG / anything else: re-encode through a canvas.
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image()
    el.onload = () => resolve(el)
    el.onerror = () => reject(new Error('Failed to load sticker image'))
    el.src = imageDataUrl
  })
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, img.naturalWidth || 512)
  canvas.height = Math.max(1, img.naturalHeight || 512)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encode failed'))), 'image/png'),
  )
  return { bytes: new Uint8Array(await blob.arrayBuffer()), contentType: 'image/png' }
}

/** Standard-mode export: full-color textured 3MF of the model and its stickers. */
export async function exportColor3mf(options: {
  baseGeometry: THREE.BufferGeometry
  baseColor: string
  baseName: string
  stickers: Sticker[]
  filename?: string
}): Promise<{ stickerCount: number }> {
  const { baseGeometry, baseColor, baseName, stickers, filename = 'spoolmark.3mf' } = options
  const baseLabel = baseName || 'Base'
  const { geometry: baseGeo } = await ensureManifoldGeometry(baseGeometry, baseLabel)

  const stack = { stickers, objectColorHex: baseColor }
  const parts: TexturedPart[] = []
  try {
    for (const sticker of stickers) {
      const geo = await buildProjectedTexturedShell(baseGeometry, sticker, stack)
      if (!geo) throw new Error(`Sticker "${sticker.name}" did not project onto the model`)
      await assertManifold(geo, sticker.name)
      parts.push({ name: sticker.name, geometry: geo, texture: await stickerTexture(sticker.imageDataUrl) })
    }

    const bytes = packageColor3mf({
      objectName: baseLabel,
      base: { name: baseLabel, geometry: baseGeo, color: baseColor },
      stickers: parts,
    })
    const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'model/3mf' })
    downloadBlob(blob, filename.endsWith('.3mf') ? filename : `${filename}.3mf`)
    return { stickerCount: parts.length }
  } finally {
    baseGeo.dispose()
    for (const p of parts) p.geometry.dispose()
  }
}
