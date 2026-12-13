/**
 * Waiting for input to settle before slow work (posterize, stack resolve,
 * print check). That work blocks the page for a few hundred ms, so it must
 * not start in the middle of a slider drag just because the pointer paused:
 * while a pointer is held it waits for the release, then settles as usual.
 */

let held = false
const releaseWaiters = new Set<() => void>()

function release() {
  if (!held) return
  held = false
  for (const waiter of [...releaseWaiters]) waiter()
}

if (typeof window !== 'undefined') {
  window.addEventListener(
    'pointerdown',
    () => {
      held = true
    },
    { capture: true },
  )
  window.addEventListener('pointerup', release, { capture: true })
  window.addEventListener('pointercancel', release, { capture: true })
  // A release outside the window (or a lost capture) must not leave work parked.
  window.addEventListener('blur', release)
}

/** Whether a mouse button, finger or pen is down (a drag may be under way). */
export function pointerHeld(): boolean {
  return held
}

/**
 * Run `fn` once input has held still for `ms` and no pointer is down.
 * Returns a cancel function.
 */
export function afterInputSettles(fn: () => void, ms: number): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  let done = false
  const onRelease = () => {
    releaseWaiters.delete(onRelease)
    arm()
  }
  const arm = () => {
    timer = setTimeout(() => {
      if (done) return
      if (pointerHeld()) {
        releaseWaiters.add(onRelease)
        return
      }
      done = true
      fn()
    }, ms)
  }
  arm()
  return () => {
    done = true
    clearTimeout(timer)
    releaseWaiters.delete(onRelease)
  }
}
