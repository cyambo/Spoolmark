/** A sticker form's submit button, with Cancel beside it in a window. */
export function FormActions({
  submitLabel,
  disabled,
  onCancel,
  onSubmit,
}: {
  submitLabel: string
  disabled: boolean
  onCancel?: () => void
  onSubmit: () => void
}) {
  const submit = (
    <button type="button" className="btn" disabled={disabled} onClick={onSubmit}>
      {submitLabel}
    </button>
  )
  if (!onCancel) return <div className="row-wrap">{submit}</div>
  return (
    <div className="colour-pick-actions">
      <button type="button" className="btn ghost" onClick={onCancel}>
        Cancel
      </button>
      {submit}
    </div>
  )
}
