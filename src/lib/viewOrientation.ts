import * as THREE from 'three'

/**
 * The viewer's camera never moves: it sits here and looks at the origin.
 * Changing the view means rotating the model group instead.
 */
export const VIEW_CAMERA_POSITION: readonly [number, number, number] = [0, 40, 140]

const WORLD_UP = new THREE.Vector3(0, 1, 0)

/** Unit vector from the origin toward the camera (world space). */
export function viewDirection(): THREE.Vector3 {
  return new THREE.Vector3(...VIEW_CAMERA_POSITION).normalize()
}

/** Screen-up for the fixed camera, as a world vector perpendicular to the view direction. */
function screenUp(view: THREE.Vector3): THREE.Vector3 {
  return WORLD_UP.clone().addScaledVector(view, -WORLD_UP.dot(view)).normalize()
}

/** Screen right and up as world vectors, for panning the model across the view. */
export function screenAxes(): { right: THREE.Vector3; up: THREE.Vector3 } {
  const view = viewDirection()
  const up = screenUp(view)
  return { right: new THREE.Vector3().crossVectors(up, view), up }
}

/**
 * Trackball-ish drag: horizontal motion spins about world Y, vertical about world X.
 * Mutates and returns `q`.
 */
export function applyDragRotation(
  q: THREE.Quaternion,
  dx: number,
  dy: number,
  speed = 0.008,
): THREE.Quaternion {
  const rotY = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), dx * speed)
  const rotX = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), dy * speed)
  return q.premultiply(rotY).premultiply(rotX)
}

/**
 * Model rotation that turns `localDir` (display space: +X right, +Y top, +Z front)
 * straight toward the camera, keeping the model's top pointing up on screen.
 * Looking straight down (or up) keeps the front toward the bottom (or top) of the screen.
 */
export function orientationFacing(localDir: THREE.Vector3): THREE.Quaternion {
  const f = localDir.clone().normalize()
  let hint: THREE.Vector3
  if (Math.abs(f.y) > 0.999) hint = new THREE.Vector3(0, 0, f.y > 0 ? -1 : 1)
  else hint = WORLD_UP.clone()
  const u = hint.addScaledVector(f, -hint.dot(f)).normalize()
  const r = new THREE.Vector3().crossVectors(u, f)

  const view = viewDirection()
  const U = screenUp(view)
  const R = new THREE.Vector3().crossVectors(U, view)

  const local = new THREE.Matrix4().makeBasis(r, u, f)
  const world = new THREE.Matrix4().makeBasis(R, U, view)
  // world * local^-1; local is orthonormal so its inverse is its transpose.
  const m = world.multiply(local.transpose())
  return new THREE.Quaternion().setFromRotationMatrix(m)
}

/**
 * Which cube region a point on a unit cube's surface (local coords in [-0.5, 0.5]) falls in:
 * the face centre, an edge strip or a corner. Returns a direction with components in {-1, 0, 1}.
 */
export function cubeRegion(
  point: THREE.Vector3,
  faceNormal: THREE.Vector3,
  band = 0.2,
): THREE.Vector3 {
  const edge = 0.5 - band
  const pick = (p: number, n: number) => {
    if (Math.abs(n) > 0.5) return Math.sign(n)
    if (p > edge) return 1
    if (p < -edge) return -1
    return 0
  }
  return new THREE.Vector3(
    pick(point.x, faceNormal.x),
    pick(point.y, faceNormal.y),
    pick(point.z, faceNormal.z),
  )
}

type Tween = { from: THREE.Quaternion; to: THREE.Quaternion; start: number; duration: number }

const TWEEN_KEY = 'viewTween'

/** Start a smooth turn of `group` to `target`. Driven by `stepViewTween` each frame. */
export function startViewTween(group: THREE.Object3D, target: THREE.Quaternion, duration = 280) {
  const tween: Tween = {
    from: group.quaternion.clone(),
    to: target.clone(),
    start: performance.now(),
    duration,
  }
  group.userData[TWEEN_KEY] = tween
}

export function cancelViewTween(group: THREE.Object3D) {
  delete group.userData[TWEEN_KEY]
}

export function stepViewTween(group: THREE.Object3D, now = performance.now()) {
  const tween = group.userData[TWEEN_KEY] as Tween | undefined
  if (!tween) return
  const t = Math.min(1, (now - tween.start) / tween.duration)
  const eased = 1 - Math.pow(1 - t, 3)
  group.quaternion.slerpQuaternions(tween.from, tween.to, eased)
  if (t >= 1) cancelViewTween(group)
}
