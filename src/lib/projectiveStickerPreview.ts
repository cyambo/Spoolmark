import * as THREE from 'three'
import type { Sticker } from '../types'
import {
  cornerFacingMin,
  nearPlaneLimit,
  ridgeAllowance,
  surfaceDepthLimit,
} from './projectionPolicy'
import {
  ensureBoundsTree,
  measureProjectorHalfDepth,
  projectionFrame,
  stickerWrapDeg,
} from './stickerProjection'

/**
 * Projective sticker preview — paints every fragment of the *source* mesh that
 * falls inside the projector band. Works for any STL: ridges/folds are the real
 * geometry (not a floating card). Mesh-clip / Decal patches drop steep walls and
 * read as peak-only shreds; a fragment shader keeps those walls.
 *
 * Planar projectors still cannot invent surface where walls flare outside the
 * orthographic rectangle — expand acceptance and clamp UVs so those walls get
 * edge color instead of bare mesh holes.
 *
 * Do NOT displace vertices along normals to beat z-fighting: that opens cracks
 * between triangles (white outlines / "separated" faces). Seat paint with
 * gl_FragDepth + polygonOffset only.
 */

export type ProjectivePreviewParams = {
  origin: THREE.Vector3
  x: THREE.Vector3
  y: THREE.Vector3
  z: THREE.Vector3
  width: number
  height: number
  maxSurfaceDepth: number
  ridge: number
  nearLimit: number
  minDot: number
  cornerMin: number
  /** Tray / hollow right-angle drip gate. Off for continuous organic folds. */
  rejectCorners: boolean
  /** Kept tiny — large normal inflate opens triangle gaps. */
  inflate: number
  depthBias: number
  /** Prefer field/mesh patch instead — huge footprints punch through. */
  oversized: boolean
}

export function projectivePreviewParams(
  baseGeometry: THREE.BufferGeometry,
  sticker: Pick<
    Sticker,
    'position' | 'normal' | 'rotation' | 'width' | 'height' | 'wrapDeg'
  >,
  _options?: { inflateMm?: number; depthBias?: number },
): ProjectivePreviewParams {
  const frame = projectionFrame(sticker)
  const wrapDeg = stickerWrapDeg(sticker)
  const measured = measureProjectorHalfDepth(
    ensureBoundsTree(baseGeometry),
    frame,
    wrapDeg,
  )
  // Hollow / punched shells (bimodal depth) keep a soft drip gate so cabin
  // rims don't paint inward. Smooth/organic folds leave it off.
  const rejectCorners = !!measured.bimodal
  const baseDepth = surfaceDepthLimit(measured.maxSurfaceDepth)
  // Hollow: climb toward (but stay below) punch-through so curved hulls keep a
  // full square. The old ~0.5mm near-band + cos(50°) drip gate shaved Benchy
  // stickers into gunwale slivers.
  const punch = measured.punchThroughAt
  const hollowFence =
    punch != null
      ? Math.min(punch - 1.25, 16)
      : Math.min(12, Math.max(baseDepth + 6, 8))
  const maxSurfaceDepth = rejectCorners
    ? Math.max(2.5, hollowFence)
    : Math.min(40, Math.max(baseDepth + 18, measured.maxSurfaceDepth + 22))
  return {
    origin: frame.origin.clone(),
    x: frame.x.clone(),
    y: frame.y.clone(),
    z: frame.z.clone(),
    width: frame.width,
    height: frame.height,
    maxSurfaceDepth,
    ridge: ridgeAllowance(measured.maxSurfaceDepth) + (rejectCorners ? 1.25 : 3.5),
    nearLimit: nearPlaneLimit(measured.maxSurfaceDepth),
    minDot: Math.cos((wrapDeg * Math.PI) / 180),
    // Soft drip floor — cos(50°) was shaving curved hollow hulls into slivers.
    cornerMin: Math.min(cornerFacingMin(wrapDeg), Math.cos((78 * Math.PI) / 180)),
    rejectCorners,
    // No geometric offset — any displace (normals or projector axis) shears
    // paint off the source mesh and reads as holes. depthTest is off instead.
    inflate: 0,
    depthBias: 0,
    oversized: !!measured.oversized,
  }
}

const vertexShader = /* glsl */ `
varying vec3 vPos;
varying vec3 vNormal;

void main() {
  vPos = position;
  vNormal = normalize(normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const fragmentShader = /* glsl */ `
uniform sampler2D map;
uniform float opacity;
uniform vec3 emissive;
uniform float emissiveIntensity;
uniform vec3 projectorOrigin;
uniform vec3 projectorX;
uniform vec3 projectorY;
uniform vec3 projectorZ;
uniform float projectorW;
uniform float projectorH;
uniform float maxSurfaceDepth;
uniform float ridgeAllowance;
uniform float nearLimit;
uniform float minDot;
uniform float cornerMin;
uniform float rejectCorners;

varying vec3 vPos;
varying vec3 vNormal;

void main() {
  float rawU = dot(vPos - projectorOrigin, projectorX) / projectorW + 0.5;
  float rawV = 0.5 - dot(vPos - projectorOrigin, projectorY) / projectorH;
  // Tight UV — flare painted lateral fins / needle shards outside the square.
  if (rawU < -0.02 || rawU > 1.02 || rawV < -0.02 || rawV > 1.02) discard;
  float u = clamp(rawU, 0.0, 1.0);
  float v = clamp(rawV, 0.0, 1.0);

  float depth = dot(projectorOrigin, projectorZ) - dot(vPos, projectorZ);
  // Always reject the back side of the projector plane (ridge poke-through).
  if (depth < -ridgeAllowance) discard;

  vec3 n = normalize(vNormal);
  if (dot(n, projectorZ) < 0.0) n = -n;
  float facing = dot(n, projectorZ);
  if (rejectCorners > 0.5) {
    // Hollow shells: keep the far fence so far walls don't paint through.
    if (depth > maxSurfaceDepth) discard;
    if (facing < minDot) discard;
    // Only true right-angle drip (cabin lips), not curved-hull falloff.
    if (depth < nearLimit && facing < cornerMin) discard;
  }
  // Organic: no far fence — any far fence left sulcus floors as gray holes.

  vec4 tex = texture2D(map, vec2(u, v));
  if (tex.a < 0.05) discard;

  // Two-light Lambert so gyri/sulci read hard through paint. Near-zero ambient
  // — any big lift flattened ridges into a solid cube.
  float ndl =
    0.55 * abs(dot(n, normalize(vec3(0.35, 0.85, 0.4)))) +
    0.35 * abs(dot(n, normalize(vec3(-0.6, 0.3, 0.75)))) +
    0.10;
  vec3 color = tex.rgb * ndl + emissive * emissiveIntensity;
  gl_FragColor = vec4(color, tex.a * opacity);
}
`

export function createProjectiveStickerMaterial(
  map: THREE.Texture,
  params: ProjectivePreviewParams,
  options?: {
    opacity?: number
    selected?: boolean
    stackIndex?: number
    ghost?: boolean
  },
): THREE.ShaderMaterial {
  const opacity = options?.opacity ?? (options?.ghost ? 0.55 : 1)
  const mat = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      map: { value: map },
      opacity: { value: opacity },
      emissive: {
        value: new THREE.Color(options?.selected ? '#c45c26' : '#000000'),
      },
      emissiveIntensity: { value: options?.selected ? 0.15 : 0 },
      projectorOrigin: { value: params.origin },
      projectorX: { value: params.x },
      projectorY: { value: params.y },
      projectorZ: { value: params.z },
      projectorW: { value: params.width },
      projectorH: { value: params.height },
      maxSurfaceDepth: { value: params.maxSurfaceDepth },
      ridgeAllowance: { value: params.ridge },
      nearLimit: { value: params.nearLimit },
      minDot: { value: params.minDot },
      cornerMin: { value: params.cornerMin },
      rejectCorners: { value: params.rejectCorners ? 1 : 0 },
      inflate: { value: 0 },
      depthBias: { value: 0 },
    },
    transparent: !!options?.ghost,
    // Depth-test OFF: coplanar source-mesh paint otherwise z-fights into
    // triangle-shaped holes. FrontSide + projector depth/facing fences stop
    // the far-wall "cube"/fin fill that DoubleSide caused. No vertex offset —
    // displacing shears paint off ridges and opens fold holes.
    depthTest: false,
    depthWrite: false,
    side: THREE.FrontSide,
    toneMapped: false,
    polygonOffset: false,
  })
  return mat
}

/** Fraction of projector UV cells whose first facing hit would pass the shader gates. */
export function projectiveUvCoverage(
  baseGeometry: THREE.BufferGeometry,
  sticker: Pick<
    Sticker,
    'position' | 'normal' | 'rotation' | 'width' | 'height' | 'wrapDeg'
  >,
  grid = 24,
): number {
  const params = projectivePreviewParams(baseGeometry, sticker)
  const bvh = ensureBoundsTree(baseGeometry)
  const probe = Math.max(params.maxSurfaceDepth * 3, 12)
  const origin = params.origin
  const ray = new THREE.Ray()
  const planePoint = new THREE.Vector3()
  let hit = 0
  let ok = 0
  for (let j = 0; j < grid; j++) {
    for (let i = 0; i < grid; i++) {
      const u = (i + 0.5) / grid
      const v = (j + 0.5) / grid
      const lx = (u - 0.5) * params.width
      const ly = (0.5 - v) * params.height
      planePoint
        .copy(origin)
        .addScaledVector(params.x, lx)
        .addScaledVector(params.y, ly)
      ray.origin.copy(planePoint).addScaledVector(params.z, probe)
      ray.direction.copy(params.z).multiplyScalar(-1)
      const casts = bvh.raycast(ray, THREE.FrontSide, 0, probe * 2) as THREE.Intersection[]
      casts.sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0))
      let found: THREE.Intersection | null = null
      for (const c of casts) {
        if (!c.point) continue
        const n = c.face?.normal?.clone() ?? params.z.clone()
        if (n.dot(params.z) < Math.min(params.minDot, -0.15)) continue
        found = c
        break
      }
      if (!found?.point) continue
      hit++
      const depth = origin.dot(params.z) - found.point.dot(params.z)
      if (depth > params.maxSurfaceDepth || depth < -params.ridge) {
        continue
      }
      const n = found.face?.normal?.clone() ?? params.z.clone()
      if (n.dot(params.z) < 0) n.negate()
      const facing = n.dot(params.z)
      if (params.rejectCorners) {
        if (facing < params.minDot) continue
        if (depth < params.nearLimit && facing < params.cornerMin) continue
      }
      ok++
    }
  }
  return hit === 0 ? 0 : ok / hit
}
