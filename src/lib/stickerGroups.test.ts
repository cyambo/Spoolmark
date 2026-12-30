import assert from 'node:assert/strict'
import type { Sticker } from '../types'
import {
  applyStickerPatch,
  dropSingletonGroups,
  groupMemberIds,
  groupCandidates,
  groupSets,
  mergeIntoGroup,
  moveRow,
  revertStickers,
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

// Merge: shared settings from the first, copies made contiguous where the first sat.
{
  const list = [
    sticker('a', { mode: 'raise', position: [1, 0, 0] }),
    sticker('x'),
    sticker('b', { mode: 'inset', width: 10, position: [2, 0, 0] }),
    sticker('c'),
  ]
  const merged = mergeIntoGroup(list, ['a', 'b'], 'g')
  assert.deepEqual(ids(merged), ['a', 'b', 'x', 'c'])
  const b = merged.find((s) => s.id === 'b')!
  assert.equal(b.groupId, 'g')
  assert.equal(b.mode, 'raise', 'takes the first copy’s settings')
  assert.equal(b.name, 'a', 'and its name')
  assert.deepEqual(b.position, [2, 0, 0], 'keeps its own place')
  assert.equal(b.width, 10, 'and its own size')
  assert.equal(mergeIntoGroup(list, ['a'], 'g'), list, 'one sticker: nothing to merge')
  assert.equal(mergeIntoGroup(list, ['a', 'gone'], 'g'), list, 'missing ids are skipped')
}

// Edits: shared fields to all, size and spin by the same factor / angle.
{
  const list = mergeIntoGroup(
    [sticker('a', { width: 20, height: 10, rotation: 0.1 }), sticker('b', { width: 10, height: 5, rotation: 1 }), sticker('c')],
    ['a', 'b'],
    'g',
  )
  const text = { text: 'Hi', color: '#000000', bold: true, fontSource: 'builtin' as const, fontName: 'Sora' }
  const next = applyStickerPatch(list, 'a', { mode: 'inset', width: 40, rotation: 0.3, position: [9, 9, 9], text })
  const [a, b, c] = next
  assert.deepEqual(b!.text, text, 'text is shared by the group')
  assert.equal(c!.text, undefined)
  assert.equal(a!.mode, 'inset')
  assert.equal(b!.mode, 'inset')
  assert.equal(c!.mode, 'raise', 'stickers outside the group are untouched')
  assert.equal(a!.width, 40)
  assert.equal(b!.width, 20, 'scaled ×2 like the edited copy')
  assert.equal(b!.height, 5, 'height not edited, not scaled')
  assert.ok(Math.abs(b!.rotation - 1.2) < 1e-9, 'turned by the same angle')
  assert.deepEqual(a!.position, [9, 9, 9])
  assert.deepEqual(b!.position, [0, 0, 0], 'position is per copy')
  // Ungrouped stickers edit alone.
  const solo = applyStickerPatch([sticker('p'), sticker('q')], 'p', { mode: 'inset' })
  assert.equal(solo[1]!.mode, 'raise')
}

// Rows and moves: a group is one row and moves as a block.
{
  const list = mergeIntoGroup([sticker('x'), sticker('a'), sticker('b'), sticker('y')], ['a', 'b'], 'g')
  const rows = stickerRows(list)
  assert.deepEqual(rows.map((r) => ids(r.members)), [['x'], ['a', 'b'], ['y']])
  assert.deepEqual(ids(moveRow(list, 'b', 1)), ['x', 'y', 'a', 'b'])
  assert.deepEqual(ids(moveRow(list, 'a', -1)), ['a', 'b', 'x', 'y'])
  assert.deepEqual(ids(moveRow(list, 'y', -1)), ['x', 'y', 'a', 'b'], 'moving past a group skips it whole')
  assert.equal(moveRow(list, 'x', -1), list, 'already at the bottom')
  assert.deepEqual(groupMemberIds(list, 'b'), ['a', 'b'])
  assert.deepEqual(groupMemberIds(list, 'x'), ['x'])
}

// Ungroup and singleton cleanup.
{
  const list = mergeIntoGroup([sticker('a', { name: 'Logo' }), sticker('b'), sticker('c')], ['a', 'b', 'c'], 'g')
  const split = ungroup(list, 'g', (base, taken) => `${base} ${taken.length + 1}`)
  assert.ok(split.every((s) => !s.groupId))
  assert.deepEqual(split.map((s) => s.name), ['Logo', 'Logo 2', 'Logo 3'])
  const one = dropSingletonGroups([sticker('a', { groupId: 'g' }), sticker('b', { groupId: 'h' }), sticker('c', { groupId: 'h' })])
  assert.equal(one[0]!.groupId, undefined)
  assert.equal(one[1]!.groupId, 'h')
}

// Grouping separate stickers: the lead's settings win, copies of the same image only.
{
  const list = [
    sticker('a', { mode: 'raise', position: [1, 0, 0] }),
    sticker('x', { imageDataUrl: 'data:other' }),
    sticker('b', { mode: 'inset', name: 'Logo', position: [2, 0, 0] }),
    sticker('c', { locked: true }),
  ]
  const led = mergeIntoGroup(list, ['a', 'b'], 'g', 'b')
  assert.deepEqual(ids(led), ['a', 'b', 'x', 'c'], 'the group sits where its first copy was')
  assert.ok(led.filter((s) => s.groupId === 'g').every((s) => s.mode === 'inset' && s.name === 'Logo'), 'the picked sticker’s settings win')
  assert.deepEqual(led.find((s) => s.id === 'a')!.position, [1, 0, 0], 'each copy keeps its place')

  assert.deepEqual(
    groupCandidates(list, 'a').map((r) => r.lead.id),
    ['b'],
    'same image only, and not locked ones',
  )
  // A group already holding copies is offered as one row; the sticker's own group is not.
  const grouped = mergeIntoGroup([...list, sticker('d')], ['b', 'd'], 'h')
  assert.deepEqual(groupCandidates(grouped, 'a').map((r) => r.members.map((m) => m.id)), [['b', 'd']])
  assert.deepEqual(groupCandidates(grouped, 'd').map((r) => r.lead.id), ['a'])
  assert.deepEqual(groupCandidates(list, 'gone'), [])
  // Adding a sticker to an existing group: one group, the old one gone.
  const joined = mergeIntoGroup(grouped, ['b', 'd', 'a'], 'k', 'b')
  assert.ok(joined.filter((s) => ['a', 'b', 'd'].includes(s.id)).every((s) => s.groupId === 'k'))
  assert.ok(!joined.some((s) => s.groupId === 'h'))
}

// The Group stickers window: one set per image with something to do.
{
  const ids = (list: Sticker[]) => groupSets(list).map((rows) => rows.map((r) => r.lead.id))
  const other = { imageDataUrl: 'data:y' }
  assert.deepEqual(ids([sticker('a'), sticker('b'), sticker('c', other)]), [['a', 'b']])
  assert.deepEqual(ids([sticker('a'), sticker('b', { locked: true })]), [], 'nothing can join')
  // A group on its own, locked or not, can still be split.
  const group = [sticker('a', { groupId: 'g', locked: true }), sticker('b', { groupId: 'g', locked: true })]
  assert.deepEqual(ids(group), [['a']])
}

// Cancel in a sticker's views: that sticker and its group go back, others don't.
{
  const before = [sticker('a'), sticker('b'), sticker('c')]
  const edited = [sticker('a', { name: 'A2' }), sticker('b', { name: 'B2' }), sticker('c')]
  assert.deepEqual(
    revertStickers(edited, before, 'a').map((s) => s.name),
    ['a', 'B2', 'c'],
  )
  const grouped = mergeIntoGroup(before, ['a', 'c'], 'g', 'a')
  assert.deepEqual(revertStickers(grouped, before, 'a'), before, 'grouping and stack order')
  assert.deepEqual(revertStickers([edited[1]!], before, 'a'), [edited[1]], 'deleted stays deleted')
}

console.log('stickerGroups tests passed')
