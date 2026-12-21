import { lazy } from 'react'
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
export const PrintPhotoPanel = lazy(() =>
  loaders.printPhoto().then((m) => ({ default: m.PrintPhotoPanel })),
)
export const EditImageDialog = lazy(() =>
  loaders.editImage().then((m) => ({ default: m.EditImageDialog })),
)
