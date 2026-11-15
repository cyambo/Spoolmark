/**
 * Standalone visual demo: brain_cut.stl + geometry-central log-map sticker.
 * Open /demo-brain.html while `npm run dev` is running.
 */
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { buildProjectedPreviewPatch } from './lib/projectedStickers'
import type { Sticker } from './types'

const hud = document.getElementById('hud')!
const canvas = document.getElementById('c') as HTMLCanvasElement

function setHud(title: string, detail = '') {
  hud.innerHTML = `<strong>${title}</strong>${detail}`
}

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  preserveDrawingBuffer: true,
})
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
renderer.setSize(window.innerWidth, window.innerHeight)
renderer.outputColorSpace = THREE.SRGBColorSpace

const scene = new THREE.Scene()
scene.background = new THREE.Color(0x1a1c1f)

const camera = new THREE.PerspectiveCamera(
  42,
  window.innerWidth / window.innerHeight,
  0.1,
  500,
)
camera.position.set(55, 45, 70)

const controls = new OrbitControls(camera, canvas)
controls.enableDamping = true
controls.target.set(0, 5, 0)

scene.add(new THREE.AmbientLight(0xffffff, 0.55))
const key = new THREE.DirectionalLight(0xffffff, 1.1)
key.position.set(40, 80, 30)
scene.add(key)
const fill = new THREE.DirectionalLight(0xa8c4ff, 0.35)
fill.position.set(-50, 20, -40)
scene.add(fill)

function makeCheckerTexture() {
  const s = 256
  const c = document.createElement('canvas')
  c.width = s
  c.height = s
  const ctx = c.getContext('2d')!
  const n = 8
  const cell = s / n
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#ff3b5c' : '#f7f3ea'
      ctx.fillRect(x * cell, y * cell, cell + 1, cell + 1)
    }
  }
  ctx.strokeStyle = '#111'
  ctx.lineWidth = 6
  ctx.strokeRect(3, 3, s - 6, s - 6)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.flipY = true
  tex.wrapS = THREE.ClampToEdgeWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  return tex
}

async function main() {
  setHud('Loading brain STL…')
  const buf = await fetch('/fixtures/brain_cut.stl').then((r) => r.arrayBuffer())
  const geometry = new STLLoader().parse(buf)
  geometry.computeVertexNormals()
  geometry.center()
  const size = new THREE.Vector3()
  geometry.computeBoundingBox()
  geometry.boundingBox!.getSize(size)
  const s = 80 / Math.max(size.x, size.y, size.z)
  geometry.scale(s, s, s)
  geometry.computeBoundingBox()

  const brain = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      color: 0xc4a484,
      roughness: 0.55,
      metalness: 0.05,
    }),
  )
  scene.add(brain)

  const raycaster = new THREE.Raycaster()
  raycaster.set(new THREE.Vector3(-12, 50, 0), new THREE.Vector3(0, -1, 0))
  const hits = raycaster.intersectObject(brain, false)
  if (!hits.length) throw new Error('no brain hit')
  const hit = hits[0]
  let n = hit.face!.normal.clone()
  n.transformDirection(brain.matrixWorld)
  if (n.y < 0) n.negate()

  const sticker = {
    id: 'demo',
    name: 'demo',
    imageDataUrl: 'data:,',
    position: hit.point.toArray() as [number, number, number],
    normal: n.toArray() as [number, number, number],
    width: 36,
    height: 36,
    rotation: 0.15,
    wrapDeg: 120,
    mode: 'color' as const,
    raiseMm: 0.4,
    shellMm: 0.2,
    maxColors: 8,
    projectRes: 28,
  } satisfies Sticker

  setHud(
    'Computing preview…',
    'log-map only — DecalGeometry fallback removed',
  )
  const t0 = performance.now()
  // Same entry as the live viewer (never Decal membranes).
  const patch = await buildProjectedPreviewPatch(geometry, sticker)
  const ms = (performance.now() - t0).toFixed(0)
  if (!patch) throw new Error('preview patch empty')
  if (patch.userData.previewSource === 'decal') {
    throw new Error('preview used DecalGeometry — membrane path must stay dead')
  }

  const tex = makeCheckerTexture()
  const stickerMesh = new THREE.Mesh(
    patch,
    new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    }),
  )
  stickerMesh.renderOrder = 2
  scene.add(stickerMesh)

  const verts = patch.getAttribute('position')!.count
  setHud(
    'Log-map preview on brain (no Decal)',
    `${verts} verts · ${ms} ms · source=${patch.userData.previewSource}`,
  )

  controls.target.copy(hit.point)
  camera.position.set(hit.point.x + 38, hit.point.y + 28, hit.point.z + 48)
  controls.update()

  const demo = window as unknown as {
    __demoReady?: boolean
    __demoMeta?: unknown
    __demoSetView?: (name: string) => void
  }
  demo.__demoReady = true
  demo.__demoMeta = {
    verts,
    ms: Number(ms),
    position: hit.point.toArray(),
  }
  demo.__demoSetView = (name: string) => {
    const p = hit.point
    if (name === 'oblique') {
      camera.position.set(p.x + 22, p.y + 12, p.z + 55)
    } else if (name === 'grazing') {
      camera.position.set(p.x + 60, p.y + 8, p.z + 10)
    } else {
      camera.position.set(p.x + 38, p.y + 28, p.z + 48)
    }
    controls.target.copy(p)
    controls.update()
    renderer.render(scene, camera)
  }

  function frame() {
    controls.update()
    renderer.render(scene, camera)
    requestAnimationFrame(frame)
  }
  frame()

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight
    camera.updateProjectionMatrix()
    renderer.setSize(window.innerWidth, window.innerHeight)
  })
}

main().catch((err) => {
  console.error(err)
  setHud('Demo failed', String(err))
  ;(window as unknown as { __demoReady?: boolean; __demoError?: string }).__demoReady =
    false
  ;(window as unknown as { __demoError?: string }).__demoError = String(err)
})
