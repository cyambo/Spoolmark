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
  return facingWithUp(f, hint)
}

/**
 * Three-quarter view of the model as it sits on the bed: `localUp` (display
 * space) points up on screen, seen from its front and a little above.
 */
export function orientationStanding(localUp: THREE.Vector3, tiltDeg = 25): THREE.Quaternion {
  const up = localUp.clone().normalize()
  // Front: the display front (+Z) as seen standing up; for an up along ±Z, the bottom.
  let front = new THREE.Vector3(0, 0, 1).addScaledVector(up, -up.z)
  if (front.lengthSq() < 0.01) front = new THREE.Vector3(0, -1, 0).addScaledVector(up, up.y)
  front.normalize()
  const t = (tiltDeg * Math.PI) / 180
  const dir = front.multiplyScalar(Math.cos(t)).addScaledVector(up, Math.sin(t))
  return facingWithUp(dir, up)
}

/** Turn `f` (display space) toward the camera with `hint` as near screen-up as it can be. */
function facingWithUp(localDir: THREE.Vector3, upHint: THREE.Vector3): THREE.Quaternion {
  const f = localDir.clone().normalize()
  const hint = upHint.clone()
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
 * How a model is first shown: from its front, turned a little to one side and
 * seen from above, so its shape reads (straight down, a cylinder is a disc).
 */
export function homeOrientation(): THREE.Quaternion {
  const up = new THREE.Vector3(0, 1, 0)
  const q = orientationStanding(up, HOME_TILT_DEG)
  return q.multiply(new THREE.Quaternion().setFromAxisAngle(up, -THREE.MathUtils.degToRad(HOME_YAW_DEG)))
}

const HOME_TILT_DEG = 40
const HOME_YAW_DEG = 25

/** Room the model may take of the view, leaving the menus and view buttons clear. */
const FIT_MARGIN = 0.74

/**
 * The zoom at which `points` (the model's, in the model group's space), turned
 * by `q`, fit a view of this width-to-height ratio.
 */
export function fitZoom(
  points: readonly THREE.Vector3[],
  q: THREE.Quaternion,
  aspect: number,
  fovDeg = 35,
): number {
  const view = viewDirection()
  const up = screenUp(view)
  const right = new THREE.Vector3().crossVectors(up, view)
  const dist = new THREE.Vector3(...VIEW_CAMERA_POSITION).length()
  const tall = Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2) * FIT_MARGIN
  const wide = tall * aspect
  const p = new THREE.Vector3()
  let zoom = Infinity
  for (const point of points) {
    p.copy(point).applyQuaternion(q)
    const near = p.dot(view)
    // Perspective: s·|y| ≤ tan·(dist − s·near), solved for s.
    const limit = (across: number, tan: number) => {
      const need = Math.abs(across) + tan * near
      return need > 0 ? (tan * dist) / need : Infinity
    }
    zoom = Math.min(zoom, limit(p.dot(up), tall), limit(p.dot(right), wide))
  }
  return Number.isFinite(zoom) ? Math.min(2, Math.max(0.3, zoom)) : 1
}

/**
 * Which cube region a point on a unit cube's surface (local coords in [-0.5, 0.5]) falls in:
 * the face center, an edge strip or a corner. Returns a direction with components in {-1, 0, 1}.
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

/** Where `group` is turning to: the running tween's end, or its current rotation. */
export function viewTweenTarget(group: THREE.Object3D): THREE.Quaternion {
  const tween = group.userData[TWEEN_KEY] as Tween | undefined
  return (tween ? tween.to : group.quaternion).clone()
}

/**
 * Rotation for the numpad view keys, applied on top of the model's rotation `q`
 * (all in world space, with the fixed camera). The `orbit` / `roll` directions are
 * the way the camera would move in Blender, so the model turns the other way:
 *   orbit dx: about the model's own up axis (turntable), +1 = camera to the right
 *   orbit dy: about the screen's horizontal axis, +1 = camera up (see more of the top)
 *   roll: about the view axis, +1 = camera rolls clockwise
 * Returns a new quaternion.
 */
export function numpadTurn(
  q: THREE.Quaternion,
  move: { orbitX?: number; orbitY?: number; roll?: number },
  step: number,
): THREE.Quaternion {
  const out = q.clone()
  const { right } = screenAxes()
  if (move.orbitX) {
    const modelUp = new THREE.Vector3(0, 1, 0).applyQuaternion(q).normalize()
    out.premultiply(new THREE.Quaternion().setFromAxisAngle(modelUp, -move.orbitX * step))
  }
  if (move.orbitY) {
    out.premultiply(new THREE.Quaternion().setFromAxisAngle(right, move.orbitY * step))
  }
  if (move.roll) {
    out.premultiply(new THREE.Quaternion().setFromAxisAngle(viewDirection(), move.roll * step))
  }
  return out
}

/** The opposite side of the current view: half a turn about the screen's vertical axis. */
export function oppositeView(q: THREE.Quaternion): THREE.Quaternion {
  const { up } = screenAxes()
  return q.clone().premultiply(new THREE.Quaternion().setFromAxisAngle(up, Math.PI))
}

export function cancelViewTween(group: THREE.Object3D) {
  delete group.userData[TWEEN_KEY]
}

export function stepViewTween(group: THREE.Object3D, now = performance.now()) {
  const tween = group.userData[TWEEN_KEY] as Tween | undefined
  if (!tween) return false
  const t = Math.min(1, (now - tween.start) / tween.duration)
  const eased = 1 - Math.pow(1 - t, 3)
  group.quaternion.slerpQuaternions(tween.from, tween.to, eased)
  if (t >= 1) cancelViewTween(group)
  return true
}
