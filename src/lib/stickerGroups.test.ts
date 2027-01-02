import assert from 'node:assert/strict'
import type { Sticker } from '../types'
import {
  applyStickerPatch,
  arrangeUnits,
  canGroup,
  clickSelection,
  copyIds,
  dropSingletonGroups,
  groupMemberIds,
  mergeIntoGroup,
  moveRows,
  revertStickers,
  samePicture,
  stickerRows,
  ungroup,
} from './stickerGroups'

function sticker(id: string, patch: Partial<Sticker> = {}): Sticker {
  return {
    id,
    name: id,
    imageDataUrl: 'data:x',
    position: [0, 0, 0],
    normal: [0, 0, 1],
    rotation: 0,
    width: 20,
    height: 20,
    mode: 'raise',
    raiseMm: 0.4,
    maxColors: 8,
    ...patch,
  }
}

const ids = (list: Sticker[]) => list.map((s) => s.id)

// Grouping: any stickers, settings untouched, contiguous where the first sat.
{
  const list = [
    sticker('a', { mode: 'raise' }),
    sticker('x'),
    sticker('b', { mode: 'inset', imageDataUrl: 'data:other' }),
    sticker('c'),
  ]
  const merged = mergeIntoGroup(list, ['b', 'a'], 'g')
  assert.deepEqual(ids(merged), ['a', 'b', 'x', 'c'])
  const b = merged.find((s) => s.id === 'b')!
  assert.equal(b.groupId, 'g')
  assert.equal(b.mode, 'inset', 'keeps its settings')
  assert.equal(b.name, 'b')
  assert.equal(mergeIntoGroup(list, ['a'], 'g'), list, 'one sticker: nothing to group')
  assert.equal(mergeIntoGroup(list, ['a', 'gone'], 'g'), list, 'missing ids are skipped')
  // Grouping one member of a group brings the whole group.
  const more = mergeIntoGroup(merged, ['a', 'c'], 'h')
  assert.deepEqual(more.filter((s) => s.groupId === 'h').map((s) => s.id), ['a', 'b', 'c'])

  assert.ok(canGroup(list, ['a', 'b']))
  assert.ok(!canGroup(list, ['a']))
  assert.ok(!canGroup(merged, ['a', 'b']), 'already one group')
  assert.ok(!canGroup(merged, ['a']))
  assert.ok(canGroup(merged, ['a', 'c']))
}

// Clicking: a group at a time, the clicked one last; toggle adds and removes.
{
  const list = mergeIntoGroup([sticker('a'), sticker('b'), sticker('c')], ['a', 'b'], 'g')
  assert.deepEqual(clickSelection(list, ['c'], 'a', false), ['b', 'a'])
  assert.deepEqual(clickSelection(list, ['c'], 'a', true), ['c', 'b', 'a'])
  assert.deepEqual(clickSelection(list, ['c', 'b', 'a'], 'b', true), ['c'])
  assert.deepEqual(clickSelection(list, ['a'], 'b', true), ['a', 'b'], 'a half picked group is completed')
  assert.deepEqual(clickSelection(list, ['a'], 'c', true), ['a', 'c'])
  assert.deepEqual(clickSelection(list, ['a'], 'gone', false), ['a'])
}

// Edits reach the selection: settings to all, size and spin by the same factor
// / angle, picture settings only to the same picture.
{
  const list = [
    sticker('a', { width: 20, height: 10, rotation: 0.1 }),
    sticker('b', { width: 10, height: 5, rotation: 1 }),
    sticker('o', { imageDataUrl: 'data:other', width: 200, height: 200 }),
    sticker('l', { locked: true }),
    sticker('c'),
  ]
  const text = { text: 'Hi', color: '#000000', bold: true, fontSource: 'builtin' as const, fontName: 'Sora' }
  const next = applyStickerPatch(
    list,
    'a',
    { mode: 'inset', width: 40, rotation: 0.3, position: [9, 9, 9], name: 'New', text },
    ['a', 'b', 'o', 'l'],
  )
  const [a, b, o, l, c] = next
  assert.equal(a!.mode, 'inset')
  assert.equal(b!.mode, 'inset')
  assert.equal(o!.mode, 'inset')
  assert.equal(c!.mode, 'raise', 'unselected stickers are untouched')
  assert.equal(l, list[3], 'locked ones too')
  assert.equal(a!.width, 40)
  assert.equal(b!.width, 20, 'scaled ×2 like the edited one')
  assert.equal(b!.height, 5, 'height not edited, not scaled')
  assert.equal(o!.width, 240, 'within the size limit')
  assert.ok(Math.abs(b!.rotation - 1.2) < 1e-9, 'turned by the same angle')
  assert.deepEqual(b!.position, [0, 0, 0], 'position is per sticker')
  assert.deepEqual(b!.text, text)
  assert.equal(b!.name, 'New')
  assert.equal(o!.text, undefined, 'another picture keeps its own')
  assert.equal(o!.name, 'o')

  const hidden = applyStickerPatch(list, 'a', { hidden: true }, ['a', 'l'])
  assert.equal(hidden[3]!.hidden, true, 'hiding reaches locked ones')
  const relief = applyStickerPatch(list, 'a', { relief: { source: 'luminance' } }, ['a', 'o'])
  assert.ok(relief[2]!.relief, 'a brightness relief suits any picture')
  const mapped = applyStickerPatch(list, 'a', { relief: { source: 'image', imageDataUrl: 'data:map' } }, ['a', 'o'])
  assert.equal(mapped[2]!.relief, undefined)
  assert.deepEqual([...samePicture(list, 'a', ['a', 'b', 'o', 'l'])], ['a', 'b'])
  assert.deepEqual(copyIds(list, 'a'), ['b', 'l', 'c', 'a'])
}

// Rows and moves: a group is one row and moves as a block.
{
  const list = mergeIntoGroup([sticker('x'), sticker('a'), sticker('b'), sticker('y')], ['a', 'b'], 'g')
  const rows = stickerRows(list)
  assert.deepEqual(rows.map((r) => ids(r.members)), [['x'], ['a', 'b'], ['y']])
  assert.deepEqual(ids(moveRows(list, ['b'], 1)), ['x', 'y', 'a', 'b'])
  assert.deepEqual(ids(moveRows(list, ['a'], -1)), ['a', 'b', 'x', 'y'])
  assert.deepEqual(ids(moveRows(list, ['y'], -1)), ['x', 'y', 'a', 'b'], 'moving past a group skips it whole')
  assert.equal(moveRows(list, ['x'], -1), list, 'already at the bottom')
  assert.deepEqual(ids(moveRows(list, ['x', 'a'], 1)), ['y', 'x', 'a', 'b'], 'two rows move together')
  assert.deepEqual(groupMemberIds(list, 'b'), ['a', 'b'])
  assert.deepEqual(groupMemberIds(list, 'x'), ['x'])

  // Alignment moves groups as blocks, unless the selection is one group.
  assert.deepEqual(arrangeUnits(list.slice(0, 3)).map(ids), [['x'], ['a', 'b']])
  assert.deepEqual(arrangeUnits(list.slice(1, 3)).map(ids), [['a'], ['b']])
}

// Ungroup and singleton cleanup.
{
  const list = mergeIntoGroup(
    [sticker('a', { name: 'Logo' }), sticker('b', { name: 'Logo' }), sticker('c', { name: 'Star' })],
    ['a', 'b', 'c'],
    'g',
  )
  const split = ungroup(list, new Set(['g']), (base, taken) => `${base} ${taken.length + 1}`)
  assert.ok(split.every((s) => !s.groupId))
  assert.deepEqual(split.map((s) => s.name), ['Logo', 'Logo 2', 'Star'], 'only shared names change')
  const one = dropSingletonGroups([sticker('a', { groupId: 'g' }), sticker('b', { groupId: 'h' }), sticker('c', { groupId: 'h' })])
  assert.equal(one[0]!.groupId, undefined)
  assert.equal(one[1]!.groupId, 'h')
}

// Cancel in a sticker's views: the selected stickers go back, others don't.
{
  const before = [sticker('a'), sticker('b'), sticker('c')]
  const edited = [sticker('a', { name: 'A2' }), sticker('b', { name: 'B2' }), sticker('c')]
  assert.deepEqual(
    revertStickers(edited, before, ['a']).map((s) => s.name),
    ['a', 'B2', 'c'],
  )
  const grouped = mergeIntoGroup(before, ['a', 'c'], 'g')
  assert.deepEqual(revertStickers(grouped, before, ['a']), before, 'grouping and stack order')
  assert.deepEqual(revertStickers([edited[1]!], before, ['a']), [edited[1]], 'deleted stays deleted')
}

// A painted area is a spot of the model: editing it leaves the rest of the selection alone.
{
  const base = { imageDataUrl: 'a', position: [0, 0, 0], normal: [0, 0, 1], width: 5, height: 5, rotation: 0 }
  const two = [{ ...base, id: 'x' }, { ...base, id: 'y' }] as unknown as Parameters<typeof applyStickerPatch>[0]
  const out = applyStickerPatch(two, 'x', { area: [{ center: [0, 0, 0], radiusMm: 2 }] }, ['x', 'y'])
  assert.ok(out[0]!.area && !out[1]!.area)
}

// Copies of a pattern are redrawn to their own sizes, so their images differ:
// they are still copies, and an edit to the pattern reaches them all.
{
  const pattern = { kind: 'stripes', tileMm: 4, angle: 0, color: '#000000', background: null }
  const list = [
    { id: 'x', imageDataUrl: 'small', pattern, width: 5, height: 5, rotation: 0 },
    { id: 'y', imageDataUrl: 'large', pattern: { ...pattern }, width: 9, height: 9, rotation: 0 },
  ] as unknown as Parameters<typeof applyStickerPatch>[0]
  assert.deepEqual(copyIds(list, 'x').sort(), ['x', 'y'])
  const edited = applyStickerPatch(list, 'x', { pattern: { ...list[0]!.pattern!, tileMm: 8 } }, ['x', 'y'])
  assert.equal(edited[1]!.pattern!.tileMm, 8)
}

console.log('stickerGroups tests passed')
