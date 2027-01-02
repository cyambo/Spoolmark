/**
 * Writing plain mesh files: binary STL, and OBJ with a material file. Both
 * take triangle soups in millimeters.
 */

/** Triangles as a flat list: nine numbers each. */
export function stlBytes(triangles: Float32Array): Uint8Array<ArrayBuffer> {
  const count = Math.floor(triangles.length / 9)
  const bytes = new Uint8Array(84 + count * 50)
  const view = new DataView(bytes.buffer)
  view.setUint32(80, count, true)
  let o = 84
  for (let t = 0; t < count; t++) {
    const p = triangles.subarray(t * 9, t * 9 + 9)
    const ux = p[3]! - p[0]!, uy = p[4]! - p[1]!, uz = p[5]! - p[2]!
    const vx = p[6]! - p[0]!, vy = p[7]! - p[1]!, vz = p[8]! - p[2]!
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
    const len = Math.hypot(n[0]!, n[1]!, n[2]!) || 1
    for (const c of n) {
      view.setFloat32(o, c / len, true)
      o += 4
    }
    for (let i = 0; i < 9; i++) {
      view.setFloat32(o, p[i]!, true)
      o += 4
    }
    o += 2
  }
  return bytes
}

export type ObjPart = { name: string; color: string; triangles: Float32Array }

const safeName = (name: string) => name.replace(/[^\w.-]+/g, '_') || 'part'

/** One object and material per part, in `mtlName`'s colors. */
export function objFiles(parts: readonly ObjPart[], mtlName: string): { obj: string; mtl: string } {
  const obj = [`mtllib ${mtlName}`]
  const mtl: string[] = []
  let base = 1
  parts.forEach((part, i) => {
    const name = `${i + 1}_${safeName(part.name)}`
    const hex = /^#?([0-9a-f]{6})/i.exec(part.color)?.[1] ?? 'cccccc'
    const rgb = [0, 2, 4].map((k) => (parseInt(hex.slice(k, k + 2), 16) / 255).toFixed(4))
    mtl.push(`newmtl ${name}`, `Kd ${rgb.join(' ')}`, '')
    obj.push(`o ${name}`, `usemtl ${name}`)
    // Corners shared by position, so each part stays one closed surface.
    const seen = new Map<string, number>()
    const faces: string[] = []
    const face: number[] = []
    for (let o = 0; o + 2 < part.triangles.length; o += 3) {
      const key = `${part.triangles[o]} ${part.triangles[o + 1]} ${part.triangles[o + 2]}`
      let index = seen.get(key)
      if (index === undefined) {
        index = base++
        seen.set(key, index)
        obj.push(`v ${key}`)
      }
      face.push(index)
      if (face.length === 3) faces.push(`f ${face.splice(0).join(' ')}`)
    }
    for (const f of faces) obj.push(f)
  })
  return { obj: obj.join('\n') + '\n', mtl: mtl.join('\n') }
}
