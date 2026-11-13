import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TMenuEntry } from '@/components';
import { partNoteKeys, partNotesTakenBy } from '@/modules/music';
import { createHistory, createMarble, createProject, toHitKey, toPartNoteKey, type TSong, type TSongPart } from '@/modules/project';
import { handNotes, ownerForKey } from '@/modules/track';
import { Inspector } from './Inspector';
import { inspectorTarget } from './inspector-target';
import { noteMenu } from './menus';
import { StudioCx } from './StudioCx';
import { boxPartNotes, clickPartNote } from './timeline/part-selection';

// Bass at 1, 1.5, 1.55 and 2 on the timeline: the third is too close to the second for one marble
const bass: TSongPart = { id: 'bass', name: 'Bass', kind: 'melodic', audio: 'audio/parts/a/bass.m4a', notes: [0.5, 1, 1.05, 1.5].map((time) => ({ time, duration: 0.3, pitch: 40 })) };
const drums: TSongPart = { id: 'drums', name: 'Drums', kind: 'drums', audio: 'audio/parts/a/drums.m4a', notes: [{ time: 0.5 }, { time: 1 }] };
const song: TSong = { id: 'song-1', name: 'take.mp3', kind: 'audio', path: 'audio/take.mp3', start: 0.5, backing: [], parts: [drums, bass] };

function studio(): StudioCx {
	const cx = new StudioCx();
	const marbles = [{ ...createMarble(0, { x: 0, y: 0.6 }, 'marble-1'), hits: [{ id: 'midi-1', time: 5, pitch: 60 }] }, createMarble(1, { x: 0.3, y: 0.6 }, 'marble-2')];
	cx.$history.set(createHistory({ ...createProject({ title: 'Take' }), songs: [song], marbles }));
	return cx;
}

function hitTimes(cx: StudioCx, marbleId: string): number[] {
	return cx.project?.marbles.find((marble) => marble.id === marbleId)?.hits.map((hit) => hit.time) ?? [];
}

function labels(entries: TMenuEntry[]): string[] {
	return entries.flatMap((entry) => (entry === 'separator' ? [] : 'section' in entry ? [`# ${entry.section}`] : [`${entry.label}${entry.checked === true ? ' ✓' : ''}`]));
}

describe("Handing a part's notes over", () => {
	beforeEach(() => {
		vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('should give a marble the free notes it can play, skip those too close, keep the selection and undo in one step', () => {
		// Prepare
		const cx = studio();
		const keys = partNoteKeys(song, bass);
		cx.$selection.set(keys);

		// Act
		const isHanded = handNotes(cx, keys, 'marble-1');

		// Assert
		expect(isHanded).toBe(true);
		expect(hitTimes(cx, 'marble-1')).toEqual([1, 1.5, 2, 5]);
		expect(cx.project?.marbles[0]?.hits.filter((hit) => hit.songId === song.id).every((hit) => hit.pitch === 40)).toBe(true);
		expect(cx.$notice.get()?.message).toBe('Marble 1 plays 3 notes · 1 skipped, too close to its notes');
		expect(cx.$selection.get()).toEqual(keys);
		expect(cx.project?.songs[0]?.parts?.[1]?.notes).toHaveLength(4);
		expect(cx.project?.songs[0]?.backing).toEqual([]);
		cx.undo();
		expect(hitTimes(cx, 'marble-1')).toEqual([5]);
	});

	it('should move notes to the marble 1 to 9 picks, free them with 0, and leave notes where they are sent already', () => {
		// Prepare
		const cx = studio();
		const keys = partNoteKeys(song, bass);
		handNotes(cx, keys, 'marble-1');
		const moved = cx.project?.marbles[0]?.hits.slice(0, 2).map((hit) => hit.id);
		const project = cx.project;
		if (project == null) throw new Error('No project');

		// Act
		handNotes(cx, keys.slice(0, 2), ownerForKey(project, '2') ?? '');

		// Assert: one marble per part note, the same notes moving
		expect(hitTimes(cx, 'marble-1')).toEqual([2, 5]);
		expect(cx.project?.marbles[1]?.hits.map((hit) => hit.id)).toEqual(moved);
		expect(cx.$notice.get()?.message).toBe('Marble 2 plays 2 notes · 2 moved from Marble 1');
		expect(partNotesTakenBy(cx.project ?? project, song, bass).map((marble) => marble?.id ?? null)).toEqual(['marble-2', 'marble-2', null, 'marble-1']);

		// Act: picking the marble that has them changes nothing
		const notice = cx.$notice.get();
		expect(handNotes(cx, keys.slice(0, 2), 'marble-2')).toBe(false);
		expect(cx.$notice.get()).toBe(notice);

		// Act: 0 is None, which frees them; a part's notes never become Backing
		handNotes(cx, keys.slice(0, 2), ownerForKey(project, '0') ?? '');

		// Assert
		expect(hitTimes(cx, 'marble-2')).toEqual([]);
		expect(cx.$notice.get()?.message).toBe('Removed 2 notes from Marble 2');
		expect(cx.project?.songs[0]?.backing).toEqual([]);
		expect(handNotes(cx, keys.slice(0, 2), ownerForKey(project, '0') ?? '')).toBe(false);
	});

	it('should make a new marble named after the part, taking the notes off the marbles that play them', () => {
		const cx = studio();
		const keys = partNoteKeys(song, bass);
		handNotes(cx, [keys[3] ?? ''], 'marble-1');
		expect(handNotes(cx, keys, 'new')).toBe(true);
		const made = cx.project?.marbles[2];
		expect(made?.name).toBe('Bass');
		expect(made?.hits.map((hit) => hit.time)).toEqual([1, 1.5, 2]);
		expect(hitTimes(cx, 'marble-1')).toEqual([5]);
		expect(cx.$notice.get()?.message).toBe('Bass plays 3 notes · 1 moved from Marble 1 · 1 skipped, too close to its notes');
	});

	it("should still move a marble's own notes, keeping their IDs", () => {
		const cx = studio();
		handNotes(cx, [toHitKey('marble-1', 'midi-1')], 'marble-2');
		expect(cx.project?.marbles[1]?.hits.map((hit) => hit.id)).toEqual(['midi-1']);
		expect(cx.$selection.get()).toEqual([toHitKey('marble-2', 'midi-1')]);
	});
});

describe("A part's note menu and inspector", () => {
	beforeEach(() => {
		vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('should offer where the note is and Played By with one check and None, but no Backing, Delete or Rebuild', () => {
		// Prepare
		const cx = studio();
		const keys = partNoteKeys(song, bass);
		handNotes(cx, [keys[1] ?? ''], 'marble-2');

		// Act
		const played = noteMenu(cx, keys[1] ?? '');
		const free = noteMenu(cx, keys[0] ?? '');
		cx.$selection.set(keys.slice(0, 2));
		const mixed = noteMenu(cx, keys[0] ?? '');

		// Assert
		expect(labels(played)).toEqual(['# Bass · Note 2 · 0:01.50', 'Go to Note', 'Play from Note', '# Played By', 'Marble 1', 'Marble 2 ✓', 'New Marble', 'None']);
		expect(labels(free).slice(-4)).toEqual(['Marble 1', 'Marble 2', 'New Marble', 'None ✓']);
		expect(labels(mixed).slice(-4)).toEqual(['Marble 1', 'Marble 2', 'New Marble', 'None']);
		const goTo = played.find((entry) => entry !== 'separator' && 'label' in entry && entry.label === 'Go to Note');
		if (goTo != null && goTo !== 'separator' && 'onSelect' in goTo) goTo.onSelect?.();
		expect(cx.$playhead.get()).toBe(1.5);
		// A marble's note has the same None, which makes it Backing, and keeps Delete Note
		const marbleNote = labels(noteMenu(cx, toHitKey('marble-1', 'midi-1')));
		expect(marbleNote).toContain('None');
		expect(marbleNote).not.toContain('Backing');
		expect(marbleNote).toContain('Delete Note');
	});

	it('should show a part note in the note inspector, read-only but for the Marble field a song note has too', () => {
		// Prepare
		const cx = studio();
		const keys = partNoteKeys(song, bass);
		handNotes(cx, [keys[1] ?? ''], 'marble-2');
		const project = cx.project;
		if (project == null) throw new Error('No project');

		// Act
		cx.$selection.set([keys[1] ?? '']);
		const one = renderToStaticMarkup(React.createElement(Inspector, { cx }));
		cx.$selection.set(keys.slice(0, 3));
		const several = renderToStaticMarkup(React.createElement(Inspector, { cx }));

		// Assert
		expect(inspectorTarget(project, [keys[1] ?? ''])).toEqual({ kind: 'hits', keys: [keys[1]] });
		expect(one).toContain('Note 2');
		expect(one).toContain('Bass · 0:01.50');
		expect(one).toContain('E2');
		expect(one).toContain('0.30 s');
		expect(one).toContain('Marble 2');
		expect(one).toContain('Part');
		expect(one).toContain('id="hit-played-by"');
		// Pitch, Time and Length are readouts: nothing to type into
		expect(one).not.toContain('<input');
		expect(several).toContain('3 notes');
		expect(several).toContain('Bass · Notes 1 to 3');
		expect(several).toContain('Several');
		expect(several).not.toContain('<input');
	});
});

describe("Selecting a part's notes", () => {
	const lane = new Set(partNoteKeys(song, bass));
	const [first = '', second = '', third = ''] = [...lane];
	const other = toPartNoteKey(song.id, 'drums', { time: 0.5 });

	it('should select one note on a click and toggle it with ⇧ among the lane’s selected notes only', () => {
		expect(clickPartNote([other, first], lane, second, false)).toEqual([second]);
		expect(clickPartNote([other, first], lane, second, true)).toEqual([first, second]);
		expect(clickPartNote([first, second], lane, first, true)).toEqual([second]);
		expect(clickPartNote([toHitKey('marble-1', 'midi-1')], lane, third, true)).toEqual([third]);
	});

	it('should box the notes in a time stretch of one lane, starting afresh from another lane', () => {
		expect(boxPartNotes(song, bass, [other], 1.6, 1.2)).toEqual([second, third]);
		expect(boxPartNotes(song, bass, [other, first], 1.2, 1.6, true)).toEqual([first, second, third]);
		expect(boxPartNotes(song, bass, [first], 3, 4)).toEqual([]);
	});
});
