import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import type { Filament, Sticker } from '../types'
import { downloadBlob } from './download'
import { buildPrintableScene, disposePrintableScene, listMeshNames } from './printableScene'
import type * as THREE from 'three'

export async function exportPrintableGlb(options: {
  baseGeometry: THREE.BufferGeometry
  baseColor: string
  baseName: string
  stickers: Sticker[]
  filaments: Filament[]
  filename?: string
}): Promise<{ meshCount: number; names: string[] }> {
  const { filename = 'stick-stl.glb', ...sceneOptions } = options

  const root = await buildPrintableScene(sceneOptions)
  try {
    const exporter = new GLTFExporter()
    const result = await exporter.parseAsync(root, {
      binary: true,
      onlyVisible: true,
    })

    const blob =
      result instanceof ArrayBuffer
        ? new Blob([result], { type: 'model/gltf-binary' })
        : new Blob([JSON.stringify(result)], { type: 'model/gltf+json' })

    downloadBlob(blob, filename.endsWith('.glb') ? filename : `${filename}.glb`)

    const names = listMeshNames(root)
    return { meshCount: names.length, names }
  } finally {
    disposePrintableScene(root)
  }
}
