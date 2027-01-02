import type { AppStore } from '../../hooks/useAppStore'
import { arrangeUnits, canGroup, copyIds } from '../../lib/stickerGroups'
import { shortcut, type ShortcutId } from '../../lib/shortcuts'
import type { Arrange } from '../../lib/surfaceMoves'

const ALIGN: { how: Arrange; label: string; key: ShortcutId; title: string }[] = [
  { how: 'left', label: 'Left', key: 'alignLeft', title: 'Line up left edges' },
  { how: 'center', label: 'Center', key: 'alignCenter', title: 'Line up centers, one above another' },
  { how: 'right', label: 'Right', key: 'alignRight', title: 'Line up right edges' },
  { how: 'top', label: 'Top', key: 'alignTop', title: 'Line up top edges' },
  { how: 'middle', label: 'Middle', key: 'alignMiddle', title: 'Line up centers, side by side' },
  { how: 'bottom', label: 'Bottom', key: 'alignBottom', title: 'Line up bottom edges' },
  { how: 'spreadAcross', label: 'Space across', key: 'spreadAcross', title: 'Equal gaps from left to right' },
  { how: 'spreadDown', label: 'Space down', key: 'spreadDown', title: 'Equal gaps from top to bottom' },
]

/**
 * Under the sticker list: what can be done with the selection as a whole.
 * Group, Ungroup and align for several stickers, and a way to pick up the
 * other stickers that show the same image.
 */
export function SelectionPanel({ store }: { store: AppStore }) {
  const ids = store.selectedStickerIds
  const picked = store.stickers.filter((s) => ids.includes(s.id))
  const lead = store.selectedSticker
  if (!lead) return null
  const several = picked.length > 1
  const grouped = picked.some((s) => s.groupId && !s.locked)
  const inGroup = lead.groupId ? store.stickers.filter((s) => s.groupId === lead.groupId).length : 0
  const copies = copyIds(store.stickers, lead.id).filter(
    (id) => !ids.includes(id) && !store.stickers.find((s) => s.id === id)!.locked,
  ).length
  const units = arrangeUnits(picked).length
  if (!several && !inGroup && !copies) return null

  return (
    <div className="selection-panel">
      {several && <span className="meta">{picked.length} stickers selected. Changes apply to all of them.</span>}
      {!several && inGroup > 1 && (
        <span className="meta">
          One of a group of {inGroup}.{' '}
          <button type="button" className="chip" onClick={() => store.selectSticker(lead.id)}>
            Select group
          </button>
        </span>
      )}
      <div className="selection-actions">
        {several && (
          <button
            type="button"
            className="btn"
            disabled={!canGroup(store.stickers, ids) || picked.some((s) => s.locked)}
            title={`Keep these together: a click selects them all (${shortcut('group')})`}
            onClick={store.groupSelected}
          >
            Group
          </button>
        )}
        {grouped && (
          <button
            type="button"
            className="btn ghost"
            title={shortcut('ungroup')}
            onClick={store.ungroupSelected}
          >
            Ungroup
          </button>
        )}
        {copies > 0 && (
          <button
            type="button"
            className="btn ghost"
            title={`${copies} other sticker${copies === 1 ? ' uses' : 's use'} this image (${shortcut('selectCopies')})`}
            onClick={store.selectCopies}
          >
            Select copies
          </button>
        )}
      </div>
      {several && (
        <div className="selection-align" role="group" aria-label="Align">
          {ALIGN.map(({ how, label, key, title }) => (
            <button
              key={how}
              type="button"
              className="chip"
              disabled={units < (how.startsWith('spread') ? 3 : 2)}
              title={`${title} (${shortcut(key)})`}
              onClick={() => store.arrangeSelected(how)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
