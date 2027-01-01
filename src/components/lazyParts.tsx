import { Component, lazy, Suspense, type ReactNode } from 'react'
import { loaders } from './lazyLoaders'

/** The split-out dialogs, as components (see lazyLoaders.ts). */
export const HelpDialog = lazy(() => loaders.help().then((m) => ({ default: m.HelpDialog })))
export const Tour = lazy(() => loaders.tour().then((m) => ({ default: m.Tour })))
export const SetupDialog = lazy(() => loaders.setup().then((m) => ({ default: m.SetupDialog })))
export const PreferencesDialog = lazy(() =>
  loaders.preferences().then((m) => ({ default: m.PreferencesDialog })),
)
export const ExampleGallery = lazy(() =>
  loaders.gallery().then((m) => ({ default: m.ExampleGallery })),
)
export const IconPickerDialog = lazy(() =>
  loaders.icons().then((m) => ({ default: m.IconPickerDialog })),
)
export const PrintPhotoPanel = lazy(() =>
  loaders.printPhoto().then((m) => ({ default: m.PrintPhotoPanel })),
)
export const EditImageDialog = lazy(() =>
  loaders.editImage().then((m) => ({ default: m.EditImageDialog })),
)

/**
 * Suspense for the split-out dialogs that also survives a failed load. After a
 * deploy replaces the hashed chunk files, a tab that stayed open gets a 404 on
 * the first click of Help or Edit image…; React.lazy would throw that during
 * render and blank the whole page. This shows a reload prompt instead.
 */
export function LazyPart({ children }: { children: ReactNode }) {
  return (
    <LazyLoadBoundary>
      <Suspense fallback={null}>{children}</Suspense>
    </LazyLoadBoundary>
  )
}

class LazyLoadBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="lazy-load-failed" role="alert">
        Couldn’t load this part of Spoolmark. It may have been updated.{' '}
        <button type="button" onClick={() => window.location.reload()}>
          Reload
        </button>
      </div>
    )
  }
}
