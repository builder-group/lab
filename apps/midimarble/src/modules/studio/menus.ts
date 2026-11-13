import React from 'react';
import { StatusGlyph, tidyMenu, type TMenuEntry } from '@/components';
import { canUngroup, FLATTEN_HELP, selectedPattern, canFollow, canPlayNote, detachSelection, followItems, hasTiedSelection, deleteHits, playedByMenu } from '@/modules/track';
import { canSplitSong, hasParts, partNoteTime, selectedPartNotes } from '@/modules/music';
import { createId, type TDecorGroup, type TPiece, type TMarble, type TSong, type TSongPart, type TProject, type TProjectCommand, type TTitle, formatTime, parseDecorKey, parseGroupKey, parseHitKey, tiedToSong, tieLabel, toHitKey, tieOf } from '@/modules/project';
import { problemSummary, problemWorkspace, type TPreflightIssue } from '@/modules/building';
import { sameSkinBodies, selectedDecorIds, updateDecorCommands } from '@/modules/scene';
import { flattenDecorPattern, moveDecorClearAction } from '@/modules/film';
import { addEntry } from './add-layers';
import { DECOR_ARRAY_ITEM } from './add-menu';
import { canCopySkin, commandItem, deleteMarble, getCommand, isCommandEnabled, type TCommandId } from './commands';
import { suggestedHitChoices } from './suggested-hits';
import type { StudioCx } from './StudioCx';

// Context menus list the same commands as the palette and the shortcuts, so each shows its key

/**
 * The hit summary's menu, like Xcode's issues and Blender's Info: every problem by name in time order, a click goes to
 * it and its detail is the tooltip; then the tips the summary counts, then Fix, and Fit to Song where the length no
 * longer matches the song
 */
export function problemMenu(cx: StudioCx, tips: readonly TPreflightIssue[] = []): TMenuEntry[] {
	const workspace = cx.$workspace.get();
	const { problems } = problemSummary(cx.simulation.$problems.get());
	const isFixable = problems.some((issue) => problemWorkspace(issue) === 'track');
	const fitToSong = getCommand('film.fitToSong');
	const issueItem = (issue: TPreflightIssue): TMenuEntry => {
		const time = issue.time ?? issue.span?.from ?? issue.target?.time;
		const isTip = issue.severity === 'info';
		return {
			// The time is the row's column, so the words don't say it again
			label: time != null ? (issue.listTitle ?? issue.title) : issue.title,
			title: issue.detail,
			icon: React.createElement(StatusGlyph, { tone: isTip ? 'warn' : 'bad', isTip, size: 12 }),
			wraps: true,
			disabled: issue.target == null,
			...(time != null ? { shortcut: formatTime(time) } : {}),
			onSelect: () => {
				if (issue.target != null) cx.revealIssue(issue.target);
			}
		};
	};
	return tidyMenu([
		...problems.map(issueItem),
		// Tips after the problems under their own heading, like Xcode's warnings after its errors
		'separator',
		...(tips.length > 0 ? [{ section: tips.length === 1 ? 'Tip' : 'Tips' }, ...tips.map(issueItem)] : []),
		'separator',
		isFixable && workspace === 'track' ? { label: 'Fix', disabled: cx.assist.isFixing, onSelect: () => void cx.assist.fix() } : null,
		isCommandEnabled(cx, fitToSong) ? commandItem(cx, 'film.fitToSong') : null
	]);
}

/** A piece's or title's color, and with it the rest of the selected pieces and titles when it is part of the selection, as one edit */
export function layerLabelCommands(cx: StudioCx, layer: TPiece | TTitle, color: string | null): TProjectCommand[] {
	const selection = cx.$selection.get();
	const ids = selection.includes(layer.id) ? selection : [layer.id];
	return cx.project != null ? labelColorCommands(cx.project, ids, color) : [];
}

function labelColorCommands(project: TProject, ids: readonly string[], color: string | null): TProjectCommand[] {
	const pieces = project.track.pieces.filter((piece) => ids.includes(piece.id));
	const commands = pieces.map((piece): TProjectCommand => ({ type: 'updatePiece', pieceId: piece.id, patch: { labelColor: color } }));
	if (!project.film.titles.some((title) => ids.includes(title.id))) return commands;
	const titles = project.film.titles.map((title) => {
		if (!ids.includes(title.id)) return title;
		const { labelColor: _labelColor, ...rest } = title;
		return color != null ? { ...rest, labelColor: color } : rest;
	});
	return [...commands, { type: 'updateFilm', film: { titles } }];
}

/** The color is chosen on a layer's icon; its menu takes it away again */
function clearLabelItem(cx: StudioCx, isSet: boolean, commands: () => TProjectCommand[]): TMenuEntry | null {
	return isSet ? { label: 'Clear Label Color', onSelect: () => cx.execute(commands()) } : null;
}

/** First in a Pattern piece's menu, named for what it flattens, as it's the one way to edit its pieces: "Flatten Zigzag" */
function flattenItem(cx: StudioCx, pieceId: string | undefined): TMenuEntry | null {
	const group = selectedPattern(cx);
	return group != null ? { ...commandItem(cx, 'edit.flatten'), label: `Flatten ${group.name}`, title: FLATTEN_HELP, onSelect: () => cx.patterns.flatten(group, pieceId) } : null;
}

/** Clear Label Color for the selected pieces' and titles' menu */
function selectionLabelItem(cx: StudioCx): TMenuEntry | null {
	const selection = cx.$selection.get();
	const first = cx.project?.track.pieces.find((piece) => selection.includes(piece.id)) ?? cx.project?.film.titles.find((title) => selection.includes(title.id));
	return first != null ? clearLabelItem(cx, first.labelColor != null, () => layerLabelCommands(cx, first, null)) : null;
}

/** Right-click on a piece, on the canvas or in the sidebar. `pieceId` is the one under the pointer, which Flatten leaves selected. */
export function pieceMenu(cx: StudioCx, pieceId?: string): TMenuEntry[] {
	// Film shows what works there: Track's edits ask for the wall
	if (cx.$workspace.get() !== 'track') return tidyMenu([commandItem(cx, 'edit.selectSameSkin'), ...blenderItems(cx), 'separator', canUngroup(cx) ? commandItem(cx, 'edit.ungroup') : null, 'separator', commandItem(cx, 'edit.rename'), selectionLabelItem(cx)]);
	const selection = cx.$selection.get();
	const selected = cx.project?.track.pieces.filter((piece) => selection.includes(piece.id)) ?? [];
	const isOnlyPiece = selected.length === 1 && ![...(cx.project?.marbles ?? []), ...(cx.project?.film.titles ?? [])].some((layer) => selection.includes(layer.id));
	// A live Pattern's pieces aren't edited one by one: no Group, Ungroup or Detach beside its Flatten
	const isPattern = selectedPattern(cx) != null;
	return tidyMenu([
		flattenItem(cx, pieceId),
		'separator',
		isOnlyPiece && tieOf(selected[0]) != null ? commandItem(cx, 'build.fix') : null,
		// At the end of what's built, as the bar's hint to accept
		isOnlyPiece && cx.bar.canFlip ? { label: 'Flip', shortcut: 'M', onSelect: () => void cx.bar.flip() } : null,
		selected.some((piece) => tieOf(piece) != null) ? commandItem(cx, 'build.rebuildFrom') : null,
		'separator',
		commandItem(cx, 'view.fitSelection'),
		'separator',
		commandItem(cx, 'edit.copy'),
		commandItem(cx, 'edit.duplicate'),
		isPattern ? null : commandItem(cx, 'edit.group'),
		!isPattern && canUngroup(cx) ? commandItem(cx, 'edit.ungroup') : null,
		commandItem(cx, 'edit.rename'),
		selectionLabelItem(cx),
		'separator',
		...(isPattern ? [] : pieceLinkItems(cx)),
		'separator',
		commandItem(cx, 'edit.delete')
	]);
}

/** Open in Blender for the selection, and Make a Copy where it wears a Pack's skin, as Final Cut offers "Open a copy in Motion" */
function blenderItems(cx: StudioCx): TMenuEntry[] {
	return [commandItem(cx, 'film.editInBlender'), ...(canCopySkin(cx) ? [commandItem(cx, 'film.makeSkinCopy')] : [])];
}

/** The piece's link: Play a Note… and Move with a Marble…, or Detach. Linking is Track's work */
function pieceLinkItems(cx: StudioCx): TMenuEntry[] {
	const follow = followItems(cx);
	return [
		{ label: 'Play a Note…', disabled: !canPlayNote(cx), onSelect: () => void getCommand('piece.playNote').run(cx) },
		{ label: 'Move with a Marble…', disabled: !canFollow(cx), submenu: follow, onSelect: () => undefined },
		{ label: 'Detach', disabled: !hasTiedSelection(cx), onSelect: () => detachSelection(cx) }
	];
}

/** Right-click on a title, in Layers or Film's preview */
export function titleMenu(cx: StudioCx, title: TTitle): TMenuEntry[] {
	return tidyMenu([commandItem(cx, 'edit.copy'), commandItem(cx, 'edit.rename'), clearLabelItem(cx, title.labelColor != null, () => layerLabelCommands(cx, title, null)), 'separator', commandItem(cx, 'edit.delete')]);
}

/** The Label Color of the selected decorations */
export function decorLabelCommands(cx: StudioCx, ids: readonly string[], color: string | null): TProjectCommand[] {
	return cx.project != null ? updateDecorCommands(cx.project, ids, { labelColor: color ?? undefined }) : [];
}

/** Right-click on the selected decorations, in Layers or Film's preview */
export function decorMenu(cx: StudioCx, overlaps: boolean): TMenuEntry[] {
	const ids = selectedDecorIds(cx.$selection.get(), cx.project?.film);
	return tidyMenu([
		...(overlaps && ids.length === 1 ? [{ label: 'Move Clear', onSelect: () => moveDecorClearAction(cx, ids[0] as string) }, 'separator' as const] : []),
		commandItem(cx, 'edit.copy'),
		commandItem(cx, 'edit.duplicate'),
		clearLabelItem(cx, cx.project?.film.decor.some((item) => ids.includes(item.id) && item.labelColor != null) === true, () => decorLabelCommands(cx, ids, null)),
		'separator',
		commandItem(cx, 'edit.group'),
		commandItem(cx, 'decor.makeArray'),
		'separator',
		commandItem(cx, 'film.editInBlender'),
		'separator',
		commandItem(cx, 'edit.delete')
	]);
}

/** Right-click on a Decor Pattern or Group: Flatten named for what it flattens, as Track's, or Ungroup */
export function decorGroupMenu(cx: StudioCx, group: TDecorGroup): TMenuEntry[] {
	return tidyMenu([
		group.pattern != null ? { ...commandItem(cx, 'edit.flatten'), label: `Flatten ${group.name}`, title: FLATTEN_HELP, onSelect: () => flattenDecorPattern(cx, group) } : commandItem(cx, 'edit.ungroup'),
		'separator',
		commandItem(cx, 'edit.copy'),
		commandItem(cx, 'edit.duplicate'),
		'separator',
		commandItem(cx, 'edit.delete')
	]);
}

/** The menu of what a right-click found in Film's preview, which it has selected; null for empty space */
export function filmObjectMenu(cx: StudioCx, id: string): TMenuEntry[] | null {
	// A grouped item stands for its Group, as a click on it selects the Group
	const group = cx.project?.film.decorGroups.find((item) => parseGroupKey(id) === item.id || item.decorIds.includes(parseDecorKey(id) ?? ''));
	if (group != null) return decorGroupMenu(cx, group);
	if (parseDecorKey(id) != null) return decorMenu(cx, false);
	const title = cx.project?.film.titles.find((item) => item.id === id);
	if (title != null) return titleMenu(cx, title);
	return cx.project?.track.pieces.some((item) => item.id === id) === true ? pieceMenu(cx) : null;
}

/** Right-click on empty space in Film's preview: what works here, as Track's canvas lists its assists */
export function filmMenu(cx: StudioCx): TMenuEntry[] {
	const working = (id: TCommandId): TMenuEntry | null => (isCommandEnabled(cx, getCommand(id)) ? commandItem(cx, id) : null);
	const array = addEntry(cx, DECOR_ARRAY_ITEM);
	return tidyMenu([working('edit.paste'), 'separator', working('decor.add'), array.disabled === true ? null : array, working('decor.scatter'), working('film.addText'), working('film.addTitle'), working('light.add'), working('camera.addShot'), 'separator', working('film.editInBlender'), 'separator', working('file.export')]);
}

/**
 * Right-click on a note in the timeline or on the wall, a marble's or a part's: where it is, then Played By. A marble's note
 * also selects its platform, rebuilds from it and deletes; a part's note is read-only, so it has none of those.
 */
export function noteMenu(cx: StudioCx, key: string): TMenuEntry[] {
	const project = cx.project;
	if (project == null) return [];
	const selected = cx.$selection.get();
	const keys = selected.includes(key) ? selected : [key];
	const fromPart = selectedPartNotes(project, [key]);
	const partNote = fromPart?.notes[0];
	const parsed = parseHitKey(key);
	const marble = project.marbles.find((item) => item.id === parsed?.marbleId);
	const hit = marble?.hits.find((item) => item.id === parsed?.hitId);
	const at = fromPart != null && partNote != null ? { name: fromPart.part.name, index: partNote.index, time: partNoteTime(fromPart.song, partNote.note) } : marble != null && hit != null ? { name: marble.name, index: marble.hits.indexOf(hit), time: hit.time } : null;
	if (at == null) return [];
	const piece = marble != null && hit != null ? project.track.pieces.find((item) => tieOf(item)?.marbleId === marble.id && tieOf(item)?.hitId === hit.id) : undefined;

	return tidyMenu([
		{ section: `${at.name} · Note ${at.index + 1} · ${formatTime(at.time)}` },
		{ label: 'Go to Note', onSelect: () => cx.$playhead.set(at.time) },
		{
			label: 'Play from Note',
			onSelect: () => {
				cx.$playhead.set(at.time);
				cx.$playing.set(true);
			}
		},
		piece != null ? { label: `Select ${piece.name ?? 'Piece'}`, onSelect: () => cx.reveal([piece.id]) } : null,
		marble != null && hit != null ? { label: 'Rebuild From Here', disabled: cx.$trackCx.get() == null || cx.assist.isBuilding === true, onSelect: () => void cx.assist.buildTrack({ marbleId: marble.id, hitId: hit.id }) } : null,
		'separator',
		...playedByMenu(cx, keys),
		'separator',
		hit != null ? { label: 'Delete Note', onSelect: () => void deleteHits(cx, keys) } : null
	]);
}

/** Right-click on a marble row or its header; `time` is where an added hit goes */
export function marbleMenu(cx: StudioCx, marble: TMarble, time?: number): TMenuEntry[] {
	const project = cx.project;
	if (project == null) return [];

	return tidyMenu([
		{ section: marble.name },
		time != null ? { label: `Add Note at ${formatTime(time)}`, onSelect: () => addHit(cx, marble, time) } : null,
		{ label: 'Select All Notes', disabled: !marble.hits.length, onSelect: () => cx.$selection.set(marble.hits.map((hit) => toHitKey(marble.id, hit.id))) },
		cx.$workspace.get() === 'film' ? { label: 'Select Same Skin', onSelect: () => cx.$selection.set(sameSkinBodies(project, marble).map((item) => item.id)) } : null,
		...(cx.$workspace.get() === 'film' ? blenderItems(cx) : []),
		...suggestedHitChoices(cx, marble),
		marble.hits.some((hit) => hit.songId != null) ? { label: tieLabel(null), onSelect: () => cx.execute([{ type: 'upsertHits', marbleId: marble.id, hits: tiedToSong(marble.hits, null) }], { label: tieLabel(null) }) } : null,
		'separator',
		{
			label: 'Rename…',
			onSelect: () => {
				cx.$selection.set([marble.id]);
				cx.renameSelection();
			}
		},
		cx.$workspace.get() === 'track' ? commandItem(cx, 'marble.add') : null,
		{ label: 'Delete Marble', disabled: project.marbles.length <= 1, onSelect: () => deleteMarble(cx, marble) }
	]);
}

export function addHit(cx: StudioCx, marble: TMarble, time: number, songId?: string): void {
	// A hit has a pitch only when it comes from a MIDI note; one placed by hand is timing alone. Added in a song, it is tied to it.
	const hit = { id: createId('hit'), time: Math.round(time * 10000) / 10000, ...(songId != null ? { songId } : {}) };
	if (cx.execute([{ type: 'upsertHits', marbleId: marble.id, hits: [hit] }])) cx.$selection.set([toHitKey(marble.id, hit.id)]);
}

/**
 * A Song layer's menu, in Layers and on its timeline row. A recording offers Split into Parts, like Logic's Stem Splitter
 * on a region, and once split, Remove Parts.
 */
export function songMenu(cx: StudioCx, song: TSong): TMenuEntry[] {
	const isRecording = song.kind === 'audio' && song.path != null;
	return tidyMenu([
		{ section: song.path != null ? song.name : 'Song' },
		// One song splits at a time; the running one says how far it is in its notice
		isRecording && !hasParts(song) ? { label: 'Split into Parts', disabled: !canSplitSong(song) || cx.sources.isSplitting(), onSelect: () => void cx.sources.splitSong(song.id) } : null,
		hasParts(song) ? { label: 'Remove Parts', onSelect: () => void cx.sources.removeParts(song.id) } : null,
		'separator',
		{ label: 'Delete Song', onSelect: () => void cx.sources.deleteSong(song.id) }
	]);
}

/** A part's lane menu: Give Part a Marble, as checking an instrument on the MIDI import sheet does, then the song's Remove Parts */
export function partMenu(cx: StudioCx, song: TSong, part: TSongPart): TMenuEntry[] {
	return [
		{ section: part.name },
		{ label: 'Give Part a Marble', onSelect: () => void cx.sources.givePartMarble(song.id, part.id) },
		'separator',
		{ label: 'Remove Parts', onSelect: () => void cx.sources.removeParts(song.id) }
	];
}
