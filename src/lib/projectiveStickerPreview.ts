import * as THREE from 'three'
import type { Sticker } from '../types'
import {
  ensureBoundsTree,
  measureProjectorHalfDepth,
  projectionFrame,
  stickerWrapDeg,
} from './stickerProjection'

export type ProjectivePreviewParams = {
  origin: THREE.Vector3
  x: THREE.Vector3
  y: THREE.Vector3
  z: THREE.Vector3
  width: number
  height: number
  maxSurfaceDepth: number
  ridgeAllowance: number
  minDot: number
}

/** Measured projector band for a sticker — used by the viewer projective shader. */
export function projectivePreviewParams(
  baseGeometry: THREE.BufferGeometry,
  sticker: Pick<Sticker, 'position' | 'normal' | 'rotation' | 'width' | 'height' | 'wrapDeg'>,
): ProjectivePreviewParams {
  const frame = projectionFrame(sticker)
  const wrapDeg = stickerWrapDeg(sticker)
  const bvh = ensureBoundsTree(baseGeometry)
  const { maxSurfaceDepth } = measureProjectorHalfDepth(bvh, frame, wrapDeg)
  return {
    origin: frame.origin.clone(),
    x: frame.x.clone(),
    y: frame.y.clone(),
    z: frame.z.clone(),
    width: frame.width,
    height: frame.height,
    maxSurfaceDepth,
    ridgeAllowance: Math.max(2.5, maxSurfaceDepth * 0.35 + 0.75),
    minDot: Math.cos((wrapDeg * Math.PI) / 180),
  }
}

/**
 * Paints the sticker onto the base mesh via orthographic projection in the
 * fragment shader. Follows every triangle in the measured depth band — grooves,
 * walls, and ridges — without a separate Decal/UV-grid mesh that can shred.
 *
 * Uses ShaderMaterial (not MeshBasicMaterial+map) because STL meshes often have
 * no UV attribute; projective UVs are computed in the fragment shader instead.
 */
export function createProjectiveStickerMaterial(
  params: ProjectivePreviewParams,
  map: THREE.Texture,
  options?: { opacity?: number; emissive?: THREE.ColorRepresentation; emissiveIntensity?: number },
): THREE.ShaderMaterial {
  const opacity = options?.opacity ?? 1
  const emissive = new THREE.Color(options?.emissive ?? '#000000')
  const emissiveIntensity = options?.emissiveIntensity ?? 0

  return new THREE.ShaderMaterial({
    uniforms: {
      map: { value: map },
      opacity: { value: opacity },
      projectorOrigin: { value: params.origin },
      projectorX: { value: params.x },
      projectorY: { value: params.y },
      projectorZ: { value: params.z },
      projectorW: { value: params.width },
      projectorH: { value: params.height },
      maxSurfaceDepth: { value: params.maxSurfaceDepth },
      ridgeAllowance: { value: params.ridgeAllowance },
      minDot: { value: params.minDot },
      emissive: { value: emissive },
      emissiveIntensity: { value: emissiveIntensity },
    },
    vertexShader: /* glsl */ `
      varying vec3 vPos;
      varying vec3 vObjNormal;

      void main() {
        vPos = position;
        vObjNormal = normal;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      uniform float opacity;
      uniform vec3 projectorOrigin;
      uniform vec3 projectorX;
      uniform vec3 projectorY;
      uniform vec3 projectorZ;
      uniform float projectorW;
      uniform float projectorH;
      uniform float maxSurfaceDepth;
      uniform float ridgeAllowance;
      uniform float minDot;
      uniform vec3 emissive;
      uniform float emissiveIntensity;

      varying vec3 vPos;
      varying vec3 vObjNormal;

      void main() {
        vec3 rel = vPos - projectorOrigin;
        float u = dot(rel, projectorX) / projectorW + 0.5;
        float v = 0.5 - dot(rel, projectorY) / projectorH;
        float depth = -dot(rel, projectorZ);

        if (u < 0.0 || u > 1.0 || v < 0.0 || v > 1.0) discard;
        if (depth > maxSurfaceDepth * 1.15 + 0.75 || depth < -ridgeAllowance) discard;

        vec3 n = normalize(vObjNormal);
        if (dot(n, projectorZ) < 0.0) n = -n;
        if (dot(n, projectorZ) < minDot) discard;

        vec4 texel = texture2D(map, vec2(u, v));
        if (texel.a < 0.02) discard;

        vec3 color = texel.rgb + emissive * emissiveIntensity;
        gl_FragColor = vec4(color, texel.a * opacity);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    depthFunc: THREE.AlwaysDepth,
    side: THREE.DoubleSide,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -20,
    polygonOffsetUnits: -20,
  })
}
