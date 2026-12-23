/**
 * Let the browser handle input and paint between the stages of slow work, so
 * one long freeze becomes several short ones. Only call it between steps whose
 * inputs can't change underneath them.
 */
export function yieldToPage(): Promise<void> {
  const scheduler = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler
  if (scheduler?.yield) return scheduler.yield()
  return new Promise((resolve) => setTimeout(resolve, 0))
}
