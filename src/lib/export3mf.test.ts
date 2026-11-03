import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { unzipSync, strFromU8 } from 'fflate'
import {
  build3mfArchive,
  objectsFromScene,
  serializePrintable3mf,
  toDisplayColor,
} from './export3mf'

function cube(name: string, color: string, x = 0) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(2, 2, 2),
    new THREE.MeshStandardMaterial({ color, name }),
  )
  mesh.name = name
  mesh.position.x = x
  return mesh
}

describe('3MF export', () => {
  it('encodes displaycolor with alpha', () => {
    expect(toDisplayColor('#C0392B')).toBe('#C0392BFF')
    expect(toDisplayColor('#abc')).toBe('#AABBCCFF')
  })

  it('writes a ZIP with core 3MF parts and one object per mesh', () => {
    const root = new THREE.Group()
    root.add(cube('Base Clay', '#C8B8A4', 0))
    root.add(cube('Signal Red', '#C0392B', 4))
    root.updateMatrixWorld(true)

    const bytes = serializePrintable3mf(root, 'demo')
    const files = unzipSync(bytes)
    const names = Object.keys(files).sort()
    expect(names).toEqual(['3D/3dmodel.model', '[Content_Types].xml', '_rels/.rels'])

    const model = strFromU8(files['3D/3dmodel.model'])
    expect(model).toContain('unit="millimeter"')
    expect(model).toContain('displaycolor="#C8B8A4FF"')
    expect(model).toContain('displaycolor="#C0392BFF"')
    expect(model).toContain('name="Base Clay"')
    expect(model).toContain('name="Signal Red"')
    expect(model).toContain('<item objectid="2"/>')
    expect(model).toContain('<item objectid="3"/>')
    expect(model.match(/<object /g)?.length).toBe(2)
    expect(model).toContain('<vertex ')
    expect(model).toContain('<triangle ')
  })

  it('escapes object names and rejects empty archives', () => {
    const objects = objectsFromScene(new THREE.Group())
    expect(objects).toEqual([])
    expect(() => build3mfArchive([])).toThrow(/no printable objects/)

    const mesh = cube('Red & "hot"', '#FF0000')
    const root = new THREE.Group()
    root.add(mesh)
    const model = strFromU8(unzipSync(serializePrintable3mf(root))['3D/3dmodel.model'])
    expect(model).toContain('Red &amp; &quot;hot&quot;')
  })
})
