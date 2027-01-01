/**
 * Where the window's layout and the one-time notices are remembered in
 * localStorage. The components that use them keep their own loaders; the
 * keys are here so a settings backup (settingsBackup.ts) can carry them too.
 */
/** Widths of the two sidebars: `{ left, right }` in px. */
export const SIDEBAR_WIDTHS_KEY = 'spoolmark.sidebarWidths'
/** Which sidebars are hidden: `{ left, right }` booleans. */
export const COLLAPSED_SIDEBARS_KEY = 'spoolmark.collapsedSidebars'
/** Open or folded panels and "More" sections: `{ [id]: boolean }`. */
export const OPEN_SECTIONS_KEY = 'spoolmark.openSections'
/** "0" once the view controls hint over the 3D view is opened, "1" once closed again; collapsed until then. */
export const VIEW_HINT_HIDDEN_KEY = 'spoolmark.viewControlsHidden'
/** The slicer, printer and setup "Keep all" was pressed for in the too-many-filaments box. */
export const KEEP_ALL_FILAMENTS_KEY = 'spoolmark-keep-all-filaments'
/** "1" once the welcome (alpha) notice has been closed. */
export const WELCOME_SEEN_KEY = 'spoolmark.alphaNoticeSeen'
/** "1" once the notice for phones and tablets has been closed. */
export const MOBILE_NOTICE_SEEN_KEY = 'spoolmark.mobileNoticeSeen'
