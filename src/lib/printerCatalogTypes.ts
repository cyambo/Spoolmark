/** Shapes of the generated printer catalog (src/lib/printerCatalog.generated.ts). */

/** One slicer's system presets for one printer model. */
export type CatalogSlicerPresets = {
  /** `printable_area` of the 0.4 mm preset (or the first), as the slicer writes it ("XxY" corners). */
  area: string[]
  /** `printable_height` (mm) of that preset. */
  height: number
  /**
   * Preset per nozzle size ("0.4"). `name` only where it isn't "<model> <nozzle> nozzle";
   * area and height only where they differ from the above. `process` is the
   * process preset the printer preset selects by default.
   */
  nozzles: Record<string, { name?: string; area?: string[]; height?: number; process?: string }>
}

export type CatalogPrinter = {
  /** Stable id, made from the model name. Saved choices refer to it. */
  id: string
  /** Maker, as the slicer's vendor file names it. */
  brand: string
  /** Shown in the Printer menu. */
  label: string
  /** The slicer's `printer_model`. */
  model: string
  /** Slicers that ship system presets for this printer. */
  presets: { orca?: CatalogSlicerPresets; bambu?: CatalogSlicerPresets }
}
