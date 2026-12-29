/** What the custom printer form holds while it is filled in. */
export type CustomPrinterDraft = { id: string | null; name: string; width: string; depth: string; height: string; filaments: string }

export const NEW_CUSTOM_PRINTER: CustomPrinterDraft = { id: null, name: '', width: '256', depth: '256', height: '256', filaments: '1' }
