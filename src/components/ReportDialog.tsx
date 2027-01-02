import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { AppStore } from '../hooks/useAppStore'
import { downloadBlob } from '../lib/download'
import { dataUrlToBytes, packProject } from '../lib/projectArchive'
import { ATTACHMENT_LIMIT, buildReportZip, REPORT_ZIP_NAME } from '../lib/reportZip'
import { canSaveProject } from './appActions'
import { onDialogClosed } from './onDialogClosed'

/** Report a bug: download a zip to attach, and open the filled-in GitHub issue. */
export function ReportDialog({
  open,
  onClose,
  ...props
}: {
  open: boolean
  onClose: () => void
  store: AppStore
  /** The new-issue link, diagnostics filled in. */
  href: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    else if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      className="import-dialog preferences-dialog report-dialog"
      aria-labelledby={titleId}
      onClose={onDialogClosed(() => {
        if (open) onClose()
      })}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      {open ? <ReportDialogBody titleId={titleId} onClose={onClose} {...props} /> : null}
    </dialog>
  )
}

/** The 3D view as a PNG, or null if it can't be read (no WebGL). */
function captureView(): string | null {
  // The view's first canvas is the scene; the view cube has its own.
  const canvas = document.querySelector<HTMLCanvasElement>('.viewer canvas')
  try {
    const url = canvas?.toDataURL('image/png')
    return url?.startsWith('data:image/png') ? url : null
  } catch {
    return null
  }
}

function ReportDialogBody({
  titleId,
  onClose,
  store,
  href,
}: {
  titleId: string
  onClose: () => void
  store: AppStore
  href: string
}) {
  // Taken once, as the dialog opens: what was on screen when they reported it.
  const [screenshot] = useState(captureView)
  const [withScreenshot, setWithScreenshot] = useState(true)
  // Off until asked for: the project holds their model and images.
  const [withProject, setWithProject] = useState(false)
  const [downloaded, setDownloaded] = useState(false)
  const hasProject = canSaveProject(store)
  // Packing a big model takes a moment, so only when it is asked for.
  const [project, setProject] = useState<{ bytes: Uint8Array | null; error: string | null }>({
    bytes: null,
    error: null,
  })
  const toggleProject = (on: boolean) => {
    setWithProject(on)
    setDownloaded(false)
    if (!on || project.bytes) return
    try {
      setProject({ bytes: packProject(store.buildProject()), error: null })
    } catch (err) {
      setProject({ bytes: null, error: err instanceof Error ? err.message : String(err) })
    }
  }
  const zip = useMemo(
    () =>
      buildReportZip({
        screenshot: withScreenshot && screenshot ? dataUrlToBytes(screenshot).bytes : null,
        project: withProject ? project.bytes : null,
      }),
    [screenshot, withScreenshot, withProject, project.bytes],
  )
  const tooBig = !!zip && zip.length > ATTACHMENT_LIMIT
  return (
    <div className="import-dialog-body preferences-body">
      <h2 id={titleId}>Report a bug</h2>
      <p className="hint">
        This opens a new issue on GitHub with your version and setup filled in. You need a GitHub
        account. Nothing is posted until you submit it there.
      </p>
      <label className="report-option">
        <input
          type="checkbox"
          checked={withScreenshot && !!screenshot}
          disabled={!screenshot}
          onChange={(e) => {
            setWithScreenshot(e.target.checked)
            setDownloaded(false)
          }}
        />
        Include screenshot
      </label>
      {withScreenshot && screenshot ? (
        <img className="report-shot" src={screenshot} alt="Screenshot of the 3D view" />
      ) : null}
      <label className="report-option">
        <input
          type="checkbox"
          checked={withProject}
          disabled={!hasProject}
          onChange={(e) => toggleProject(e.target.checked)}
        />
        Include project
      </label>
      <p className="hint">
        The project holds your model and images. What you attach to an issue is public.
      </p>
      {withProject && project.error ? (
        <p className="hint warn" role="alert">
          Couldn’t include the project: {project.error}
        </p>
      ) : null}
      {tooBig ? (
        <p className="hint warn" role="alert">
          The zip is {Math.ceil(zip.length / 1_000_000)} MB and GitHub takes up to{' '}
          {ATTACHMENT_LIMIT / 1_000_000} MB. Leave the project out, or share it with a link.
        </p>
      ) : null}
      {downloaded ? (
        <p className="hint" role="status">
          Drag <strong>{REPORT_ZIP_NAME}</strong> from your downloads into the <strong>Files</strong>{' '}
          box of the issue.
        </p>
      ) : null}
      <div className="dialog-actions">
        <button type="button" className="btn ghost" onClick={onClose}>
          Close
        </button>
        {/* A real link, so the browser doesn't take the new tab for a popup. */}
        <a
          className="btn primary"
          href={href}
          target="_blank"
          rel="noreferrer"
          onClick={() => {
            if (!zip) return
            downloadBlob(new Blob([zip as BlobPart], { type: 'application/zip' }), REPORT_ZIP_NAME)
            setDownloaded(true)
          }}
        >
          {zip ? 'Download zip and open issue' : 'Open issue'}
        </a>
      </div>
    </div>
  )
}
