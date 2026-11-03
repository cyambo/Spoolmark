import * as THREE from 'three'

/** Build a basis where +Z aligns with the surface normal. */
export function stickerBasis(normal: THREE.Vector3): {
  x: THREE.Vector3
  y: THREE.Vector3
  z: THREE.Vector3
} {
  const z = normal.clone().normalize()
  const up = Math.abs(z.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)
  const x = new THREE.Vector3().crossVectors(up, z).normalize()
  const y = new THREE.Vector3().crossVectors(z, x).normalize()
  return { x, y, z }
}

export function stickerQuaternion(
  normal: [number, number, number],
  rotation: number,
): THREE.Quaternion {
  const n = new THREE.Vector3(...normal)
  const { x, y, z } = stickerBasis(n)
  const m = new THREE.Matrix4().makeBasis(x, y, z)
  const q = new THREE.Quaternion().setFromRotationMatrix(m)
  const spin = new THREE.Quaternion().setFromAxisAngle(z, rotation)
  return q.multiply(spin)
}

export function stickerDepthMm(mode: string, raiseMm: number, recessMm: number, shellMm: number) {
  if (mode === 'raise') return Math.max(0.05, raiseMm)
  if (mode === 'recess') return Math.max(0.05, recessMm)
  if (mode === 'combined') return Math.max(0.05, raiseMm + recessMm)
  return Math.max(0.05, shellMm)
}

/** Offset along normal so the shell sits mostly outside (raise) or mostly inside (recess). */
export function stickerCenterOffset(
  mode: string,
  raiseMm: number,
  recessMm: number,
  shellMm: number,
): number {
  const depth = stickerDepthMm(mode, raiseMm, recessMm, shellMm)
  if (mode === 'raise') return depth / 2 + 0.02
  if (mode === 'recess') return -(depth / 2) - 0.02
  if (mode === 'combined') return (raiseMm - recessMm) / 2
  return depth / 2 + 0.02
}
