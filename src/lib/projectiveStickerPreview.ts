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
  inflate: number
  /** Prefer field/mesh patch instead — huge footprints punch through. */
  oversized: boolean
}

export function projectivePreviewParams(
  baseGeometry: THREE.BufferGeometry,
  sticker: Pick<
    Sticker,
    'position' | 'normal' | 'rotation' | 'width' | 'height' | 'wrapDeg'
  >,
  options?: { inflateMm?: number },
): ProjectivePreviewParams {
  const frame = projectionFrame(sticker)
  const wrapDeg = stickerWrapDeg(sticker)
  const measured = measureProjectorHalfDepth(
    ensureBoundsTree(baseGeometry),
    frame,
    wrapDeg,
  )
  // Hollow / punched shells (bimodal depth) keep the tray corner gate so cabin
  // rims don't drip inward. Smooth/organic folds leave it off.
  const rejectCorners = !!measured.bimodal
  const baseDepth = surfaceDepthLimit(measured.maxSurfaceDepth)
  // Organic: deep sulci (p90≈24). Depth-test stops opposite-side through-paint
  // so the fence can sit high without filling the mesh into a cube.
  const maxSurfaceDepth = rejectCorners
    ? baseDepth + 3.5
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
    cornerMin: cornerFacingMin(wrapDeg),
    rejectCorners,
    // Inflate + frag-depth bias seat paint in front of the source mesh.
    inflate: Math.max(0.2, options?.inflateMm ?? 0.35),
    oversized: !!measured.oversized,
  }
}

const vertexShader = /* glsl */ `
uniform float inflate;
varying vec3 vPos;
varying vec3 vNormal;

void main() {
  vPos = position;
  vNormal = normalize(normal);
  vec3 inflated = position + vNormal * inflate;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(inflated, 1.0);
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
  // Modest UV flare so groove walls still paint; wider values painted lateral
  // fins outside the sticker as floating shards.
  if (rawU < -0.35 || rawU > 1.35 || rawV < -0.35 || rawV > 1.35) discard;
  float u = clamp(rawU, 0.0, 1.0);
  float v = clamp(rawV, 0.0, 1.0);

  float depth = dot(projectorOrigin, projectorZ) - dot(vPos, projectorZ);
  float farFence = max(maxSurfaceDepth, 16.0);
  if (depth > farFence || depth < -ridgeAllowance) discard;

  vec3 n = normalize(vNormal);
  if (dot(n, projectorZ) < 0.0) n = -n;
  float facing = dot(n, projectorZ);
  if (rejectCorners > 0.5) {
    if (facing < minDot) discard;
    if (depth < nearLimit && facing < cornerMin) discard;
  } else {
    // Organic: keep steep groove walls; only drop extremely grazing deep
    // shells that still sneak past depth-test as silhouette fins.
    if (depth > farFence * 0.9 && facing < 0.05) discard;
  }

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
  // Pull sticker closer in the depth test so groove floors win against the
  // source mesh without turning depthTest off (that filled sulci into a cube).
  gl_FragDepth = gl_FragCoord.z - 0.0008;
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
  const stackIndex = Math.max(0, options?.stackIndex ?? 0)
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
      inflate: { value: params.inflate },
    },
    transparent: !!options?.ghost,
    // Depth-test on for every mesh: off + DoubleSide filled organic sulci into
    // a cube; off + FrontSide still let far-side fragments show as fins.
    // Frag-depth bias + inflate keep groove floors from z-fighting away.
    depthTest: true,
    depthWrite: false,
    side: THREE.FrontSide,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -800 - stackIndex * 2,
    polygonOffsetUnits: -800 - stackIndex * 2,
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
      if (depth > Math.max(params.maxSurfaceDepth, 14) || depth < -params.ridge) {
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
