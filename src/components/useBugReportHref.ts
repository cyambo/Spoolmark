import type { AppStore } from '../hooks/useAppStore'
import { useGoogleFontsAllowed, useHiddenSlicers } from '../hooks/usePreferences'
import { bugReportUrl } from '../lib/bugReport'
import { desktopBridge } from '../lib/desktopMenu'
import { isNeutralAdjust } from '../lib/imageAdjust'
import type { CollapsedSidebars } from '../lib/sidebars'
import { stickerHasRelief } from '../lib/stickerRelief'
import { lastReaderWasFlipper } from '../lib/tagScanner'
import { isWebSerialSupported } from '../lib/td1s'

/** Help › Report a bug: a new GitHub issue with the diagnostics filled in. */
export function useBugReportHref(
  store: AppStore,
  unusedFilamentCount: number,
  hiddenSidebars: CollapsedSidebars,
): string {
  const googleFonts = useGoogleFontsAllowed()
  const hiddenSlicers = useHiddenSlicers()
  return bugReportUrl({
    version: __APP_VERSION__,
    commit: __APP_COMMIT__,
    slicerTarget: store.slicerTarget,
    layerHeightMm: store.layerHeightMm,
    mixSublayers: store.mixSublayers,
    changeSeconds: store.changeSecondsCustom ? store.changeSeconds : null,
    modelKind: store.modelKind,
    printSpin: store.printSpin,
    stickerCount: store.stickers.length,
    groupCount: new Set(store.stickers.flatMap((s) => (s.groupId ? [s.groupId] : []))).size,
    projectFontCount: store.projectFonts.length,
    adjustedStickerCount: store.stickers.filter((s) => !isNeutralAdjust(s.adjust)).length,
    qrStickerCount: store.stickers.filter((s) => s.qr).length,
    patternStickerCount: store.stickers.filter((s) => s.pattern).length,
    paintedStickerCount: store.stickers.filter((s) => s.area?.length).length,
    modelPaintSteps: store.paint.length,
    modelPattern: store.paint.find((d) => d.pattern)?.pattern?.kind,
    reliefStickerCount: store.stickers.filter((s) => stickerHasRelief(s)).length,
    colorHeightStickerCount: store.stickers.filter((s) => s.colorHeights).length,
    filamentCount: store.filaments.length,
    unusedFilamentCount,
    userAgent: navigator.userAgent,
    webSerial: isWebSerialSupported(),
    tagReaderFlipper: lastReaderWasFlipper(),
    googleFonts,
    hiddenSlicers,
    autoAlign: store.autoAlign,
    hiddenSidebars,
    desktop: !!desktopBridge(),
    offlineCopy: !!navigator.serviceWorker?.controller,
    location: window.location.origin + window.location.pathname,
  })
}
