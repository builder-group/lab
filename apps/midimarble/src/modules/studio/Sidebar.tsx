import { useFeatureState } from 'feature-react/state';
import { Anchor, AudioLines, Bookmark, Box, BrickWall, ChevronRight, Eye, EyeOff, Folder, Globe, Lightbulb, Lock, LockOpen, Music, Sparkles, Sun, Type, Video } from 'lucide-react';
import React from 'react';
import { HelpTip, openContextMenu, RenameField } from '@/components';
import { attachState, decorTips, layerName, type TPreflightIssue, patternOfPiece } from '@/modules/building';
import { PieceIcon, useRunPreflight } from '@/modules/canvas';
import { GroupIcon } from '@/modules/canvas';
import { badgeStyles, cameraBadge, isTip, layerStatus, pieceWarnings, rowWarnings, StatusIcon, type TBadgeStatus, groupSelection, worstBadge } from '@/modules/track';
import { madeInBlenderCommands, madeInBlenderLayer, selectedDecorIds, updateDecorCommands, updateLightCommands } from '@/modules/scene';
import { revealMadeInBlender } from '@/modules/film';
import { isPatternGroup, type TPiece, type TProject, formatTime, SCENE_KEY, tieOf, toGroupKey } from '@/modules/project';
import { soundsHit, type THitResult, type TResolvedPiece } from '@/modules/simulation';
import { commandItem } from './commands';
import { inspectorTarget } from './inspector-target';
import { LabelColorInput } from './LabelColorInput';
import { decorGroupMenu, decorLabelCommands, decorMenu, layerLabelCommands, marbleMenu, pieceMenu, songMenu, titleMenu } from './menus';
import { buildOutline, collapsedGroups, DECOR_KEY, groupsOfSelection, isFilmRow, isSelectableRow, pieceOfNoteKey, type TOutlineRow } from './outline';
import { AddLayerButton, addEntry } from './add-layers';
import { DECOR_ARRAY_ITEM } from './add-menu';
import type { StudioCx, TWorkspace } from './StudioCx';

/** Full-height sidebar after Paper and Figma, and only Layers, with its + */

export const Sidebar: React.FC<TSidebarProps> = (props) => {
	const { cx } = props;
	const history = useFeatureState(cx.$history);
	const workspace = useFeatureState(cx.$workspace);
	const project = history?.present;
	if (project == null) return null;

	return (
		<aside className="mm-sidebar flex w-[264px] shrink-0 flex-col" aria-label="Sidebar">
			<div className="mm-sidebar-head">
				<span>Layers</span>
				<AddLayerButton cx={cx} workspace={workspace} place="layers" />
			</div>
			<Layers cx={cx} project={project} workspace={workspace} />
			<BuildTag cx={cx} />
		</aside>
	);
};

/**
 * Which build this is, quiet at Layers' foot like Blender's status line: the version from package.json, "dev" from a
 * dev server, and the commit, as "0.0.1 (d11a27aa)". A click copies it
 */
const BuildTag: React.FC<{ cx: StudioCx }> = (props) => {
	const { cx } = props;
	// Defined by Vite at build time; the unit tests run without them
	const commit = typeof __APP_COMMIT__ === 'string' ? __APP_COMMIT__ : 'unknown';
	const version = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '';
	const build = `${version}${import.meta.env.DEV ? ' dev' : ''} (${commit})`.trim();
	return (
		<button
			className="mm-build-tag"
			onClick={() => {
				navigator.clipboard.writeText(build).then(
					() => cx.notify(`Copied ${build}`),
					() => cx.notify("The build couldn't be copied")
				);
			}}
			title={`MidiMarble ${build}. Click to copy`}
			type="button"
		>
			{build}
		</button>
	);
};

interface TSidebarProps {
	cx: StudioCx;
}

// MARK: - Layers

/**
 * The project's layers like Figma UI3's layer list. Each layer with a row in the timeline shares its selection
 * with that row. The Scene comes first, like Blender's Scene Collection, and a
 * click on empty space selects it, then the Camera with its shots, the Wall, the Song and the marbles with their pieces;
 * Film adds the Lights, the titles and Decor. Up and Down move the selection, Left and Right
 * fold a group.
 */
const Layers: React.FC<{ cx: StudioCx; project: TProject; workspace: TWorkspace }> = (props) => {
	const { cx, project, workspace } = props;
	const selection = useFeatureState(cx.$selection);
	const renaming = useFeatureState(cx.$renaming);
	const result = useFeatureState(cx.simulation.$result);
	const hidden = useFeatureState(cx.$hidden);
	const locked = useFeatureState(cx.$locked);
	// What the user folded the other way, per workspace, while this stays open
	const [toggled, setToggled] = React.useState<Record<TWorkspace, string[]>>({ track: [], film: [] });
	const collapsed = React.useMemo(() => collapsedGroups(project, workspace, toggled[workspace]), [project, workspace, toggled]);
	const treeRef = React.useRef<HTMLDivElement>(null);
	const wasRenamingRef = React.useRef(false);

	const pieceResults = React.useMemo(() => new Map((result?.pieces ?? []).map((piece) => [piece.pieceId, piece])), [result]);
	const blenderObjects = useFeatureState(cx.film.$blenderObjects);
	// Badges wait while Build Track works: each step would check the whole run again, and the hit summary says Building…
	const preflight = useRunPreflight(cx);
	// A piece's Problems and tips, from the one source the bar, the inspector and the hit summary read, each on one row
	const warnings = React.useMemo(() => rowWarnings(pieceWarnings(preflight), (id) => layerName(project, id)), [preflight, project]);
	const tips = React.useMemo(() => (preflight != null ? decorTips(preflight) : null), [preflight]);
	// The Camera row wears its framing problem in both workspaces, as both summaries count it
	const camera = React.useMemo(() => cameraBadge(preflight), [preflight]);
	const hitResults = React.useMemo(() => new Map((result?.hits ?? []).flatMap((hit) => (hit.pieceId == null ? [] : [[hit.pieceId, hit] as const]))), [result]);
	const rows = React.useMemo(() => buildOutline(project, { collapsed, workspace, blenderObjects }), [project, collapsed, workspace, blenderObjects]);
	const isFilm = workspace === 'film';
	// Rows that Shift ranges and the arrow keys visit; Track's arrows stay out of the Film rows
	const order = rows.filter((row) => isSelectableRow(row) && (isFilm || !isFilmRow(row))).map((row) => row.id);
	const selectedSet = new Set(selection);
	const groupRowIds = new Set(rows.flatMap((row) => (row.kind === 'patternGroup' || row.kind === 'decorGroup' ? [row.id] : [])));
	const selectedMarbles = new Set(selection.flatMap((key) => (key.startsWith('hit:') ? [key.split(':')[1] ?? ''] : [])));
	// A selected note's piece, even inside a Pattern, gets the lighter tint, as its note is what's selected
	const notePieces = new Set(selection.flatMap((key) => pieceOfNoteKey(project, key) ?? []));
	const isSceneSelected = inspectorTarget(project, selection, workspace).kind === 'scene';

	function isSelected(row: TOutlineRow): boolean {
		if (row.kind === 'scene') return isSceneSelected;
		// A group such as Pieces only gathers rows; like Figma only the selected rows are tinted, not their group
		if (row.kind === 'group') return false;
		// A selected Group's rows take the lighter tint, as Figma's children of a selected frame do, though its pieces are selected with it
		if (row.parentId != null && groupRowIds.has(row.parentId) && selectedSet.has(row.parentId)) return false;
		return selectedSet.has(row.id);
	}

	// The children of a selected marble or camera and a marble whose hits are selected get the lighter tint
	function isInSelection(row: TOutlineRow): boolean {
		if (row.kind === 'marble') return selectedMarbles.has(row.marble.id);
		if (notePieces.has(row.id)) return true;
		return row.parentId != null && selectedSet.has(row.parentId);
	}

	const isTinted = (row: TOutlineRow | undefined): boolean => row != null && (isSelected(row) || isInSelection(row));

	// Return focus to the list after a rename, like Finder, so the arrow keys keep working
	React.useEffect(() => {
		if (wasRenamingRef.current && renaming == null) treeRef.current?.focus({ preventScroll: true });
		wasRenamingRef.current = renaming != null && rows.some((row) => row.id === renaming);
	}, [renaming, rows]);

	// A selection made elsewhere, such as on the wall, opens its group and scrolls its row into view like Figma
	const first = selection[0];
	React.useEffect(() => {
		if (first == null) return;
		const closed = groupsOfSelection(project, [first]).filter((key) => collapsed.includes(key));
		if (closed.length > 0) {
			setToggled((current) => ({ ...current, [workspace]: [...current[workspace].filter((key) => !closed.includes(key)), ...closed.filter((key) => !current[workspace].includes(key))] }));
			return;
		}
		const shown = pieceOfNoteKey(project, first) ?? first;
		treeRef.current?.querySelector(`[data-id="${CSS.escape(shown)}"]`)?.scrollIntoView({ block: 'nearest' });
	}, [first, collapsed.length]); // eslint-disable-line react-hooks/exhaustive-deps -- only a new selection opens a group, and the row scrolls in once its group opened

	function toggleGroup(groupKey: string, isOpen?: boolean): void {
		const isClosed = collapsed.includes(groupKey);
		if ((isOpen ?? isClosed) !== isClosed) return;
		setToggled((current) => {
			const list = current[workspace];
			return { ...current, [workspace]: list.includes(groupKey) ? list.filter((item) => item !== groupKey) : [...list, groupKey] };
		});
	}

	/** Click selects, ⌘-click toggles and Shift-click selects the range of rows, like Figma's layers and Finder */
	function select(row: TOutlineRow, event?: React.MouseEvent): void {
		if (row.kind === 'scene') {
			cx.$selection.set([]);
			return;
		}
		if (!isFilm && isFilmRow(row)) cx.$workspace.set('film');
		const current = cx.$selection.get();
		if (row.kind === 'group') {
			const isAdding = event?.metaKey === true || event?.shiftKey === true;
			cx.$selection.set(isAdding ? [...current.filter((id) => !row.childIds.includes(id)), ...row.childIds] : row.childIds);
			return;
		}
		const anchor = current[0];
		if (event?.shiftKey === true && anchor != null && order.includes(anchor) && order.includes(row.id)) {
			const from = Math.min(order.indexOf(anchor), order.indexOf(row.id));
			const to = Math.max(order.indexOf(anchor), order.indexOf(row.id));
			// The first selected row stays the anchor for the next Shift-click
			cx.$selection.set([anchor, ...order.slice(from, to + 1).filter((item) => item !== anchor)]);
			return;
		}
		if (event?.shiftKey === true || event?.metaKey === true) {
			cx.$selection.set(current.includes(row.id) ? current.filter((item) => item !== row.id) : [...current, row.id]);
			return;
		}
		// A Group selects with its pieces, like a collection's objects in Blender
		if (row.kind === 'patternGroup') {
			cx.$selection.set(groupSelection(row.group));
			cx.$trackCx.get()?.revealOnceSimulated(row.group.pieceIds);
			return;
		}
		// A Decor Pattern's item selects its Pattern, as a live Pattern's piece does in Track; a plain Group's item is itself
		const decorPattern = row.kind === 'decor' ? project.film.decorGroups.find((group) => group.pattern != null && group.decorIds.includes(row.decor.id)) : null;
		if (decorPattern != null) {
			cx.$selection.set([toGroupKey(decorPattern.id)]);
			return;
		}
		// In Track a live Pattern's piece selects its Group; in Film it's a piece to dress
		const live = row.kind === 'piece' && cx.$workspace.get() === 'track' ? patternOfPiece(project, row.id) : null;
		if (live != null) {
			cx.$selection.set(groupSelection(live));
			cx.$trackCx.get()?.revealOnceSimulated(live.pieceIds);
			return;
		}
		// Marbles and pieces are brought into view on the wall
		if (row.kind === 'marble' || row.kind === 'piece') cx.reveal([row.id]);
		else cx.$selection.set([row.id]);
	}

	function onKeyDown(event: React.KeyboardEvent): void {
		if (event.target !== treeRef.current || event.metaKey || event.ctrlKey || event.altKey) return;
		const row = rows.find((item) => item.id === selection[0]);
		const index = order.indexOf(selection[0] ?? SCENE_KEY);
		const groupKey = row != null && 'groupKey' in row ? row.groupKey : null;
		const isOpenGroup = row != null && 'isOpen' in row && row.isOpen && (!('hasChildren' in row) || row.hasChildren);
		let handled = true;
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			const nextId = order[index < 0 ? 0 : Math.min(order.length - 1, Math.max(0, index + (event.key === 'ArrowDown' ? 1 : -1)))];
			const next = rows.find((item) => item.id === nextId);
			if (next != null) select(next);
		} else if (event.key === 'ArrowLeft' && row != null) {
			const parent = rows.find((item) => item.id === row.parentId);
			if (groupKey != null && isOpenGroup) toggleGroup(groupKey, false);
			else if (parent != null && isSelectableRow(parent)) select(parent);
			else if (parent != null && 'groupKey' in parent) toggleGroup(parent.groupKey, false);
		} else if (event.key === 'ArrowRight' && groupKey != null) {
			toggleGroup(groupKey, true);
		} else if (event.key === 'Enter' && row != null && canRename(row)) {
			cx.$renaming.set(row.id);
		} else {
			handled = false;
		}
		if (!handled) return;
		// Keep the studio's arrow and Return shortcuts from also acting on the canvas and timeline
		event.preventDefault();
		event.stopPropagation();
	}

	function openMenu(row: TOutlineRow, event: React.MouseEvent): void {
		if (!isTinted(row) || row.kind === 'group') select(row);
		if (row.kind === 'marble') openContextMenu(event, marbleMenu(cx, row.marble));
		else if (row.kind === 'piece' || row.kind === 'patternGroup') openContextMenu(event, pieceMenu(cx));
		else if (row.kind === 'song') openContextMenu(event, songMenu(cx, row.source));
		else if (row.kind === 'light') openContextMenu(event, [commandItem(cx, 'light.add'), ...(row.light != null ? [commandItem(cx, 'edit.delete')] : [])]);
		else if (row.kind === 'title') openContextMenu(event, titleMenu(cx, row.title));
		else if (row.kind === 'decor') openContextMenu(event, decorMenu(cx, tips?.has(row.id) === true));
		else if (row.kind === 'decorGroup') openContextMenu(event, decorGroupMenu(cx, row.group));
		else if (row.kind === 'madeInBlender') openContextMenu(event, [{ label: 'Open in Blender', onSelect: () => revealMadeInBlender(cx, row.name) }]);
		// What the Add menu adds here, as the Lights and Camera rows offer theirs
		else if (row.kind === 'group' && row.id === DECOR_KEY) openContextMenu(event, [commandItem(cx, 'decor.add'), addEntry(cx, DECOR_ARRAY_ITEM), commandItem(cx, 'decor.scatter')]);
		else if (row.kind === 'camera' || row.kind === 'shot') openContextMenu(event, [commandItem(cx, 'camera.addShot'), ...(row.kind === 'shot' ? [commandItem(cx, 'edit.delete')] : [])]);
		else event.preventDefault();
	}

	useAgentTouchedRows(cx, treeRef);

	// One object for every row and render, so a memoized row re-renders only when its own props change; each action is this render's
	const latestRef = React.useRef({ select, openMenu, toggleGroup });
	React.useLayoutEffect(() => {
		latestRef.current = { select, openMenu, toggleGroup };
	});
	const rowActions = React.useMemo<TRowActions>(
		() => ({
			onClick: (row, event) => latestRef.current.select(row, event),
			onContextMenu: (row, event) => latestRef.current.openMenu(row, event),
			onToggle: (groupKey) => latestRef.current.toggleGroup(groupKey)
		}),
		[]
	);

	return (
		<section aria-label="Layers" data-quick-help="layers" className="flex min-h-0 flex-1 flex-col">
			<div ref={treeRef} role="tree" aria-label="Layers" aria-multiselectable tabIndex={0} className="mm-layers min-h-0 flex-1 overflow-y-auto pb-3" onKeyDown={onKeyDown} onClick={(event) => {
				// Empty space below or beside the rows selects the Scene
				if (event.target === event.currentTarget && !event.shiftKey && !event.metaKey) cx.$selection.set([]);
			}}>
				{rows.map((row, index) => {
					// Like Figma, adjacent highlighted rows join into one block
					const joins = { top: isTinted(row) && isTinted(rows[index - 1]), bottom: isTinted(row) && isTinted(rows[index + 1]) };
					const common = {
						row,
						isSelected: isSelected(row),
						isInSelection: !isSelected(row) && isInSelection(row),
						joinsTop: joins.top,
						joinsBottom: joins.bottom,
						actions: rowActions
					};
					if (row.kind === 'piece') {
						return (
							<PieceRow
								key={row.id}
								{...common}
								cx={cx}
								piece={row.piece}
								isRenaming={renaming === row.id}
								isHidden={hidden.includes(row.id)}
								isLocked={locked.includes(row.id)}
								status={pieceRowStatus(row.piece, pieceResults.get(row.id), hitResults.get(row.id), warnings.get(row.id)?.[0])}
								issue={warnings.get(row.id)?.[0]?.title}
								hitTime={hitResults.get(row.id)?.targetTime}
							/>
						);
					}
					if (row.kind === 'decor' || row.kind === 'madeInBlender') {
						return <DecorRow key={row.id} {...common} cx={cx} isRenaming={renaming === row.id} tip={tips?.get(row.id)?.label} />;
					}
					// A Pattern or Group, and a marble open or folded, badges the worst of its pieces, as Xcode's navigator badges a folder
					const folded = row.kind === 'marble' ? project.track.pieces.filter((piece) => tieOf(piece)?.marbleId === row.marble.id).map((piece) => piece.id) : null;
					const badge = row.kind === 'patternGroup' ? groupRowBadge(project, row.group.pieceIds, pieceResults, hitResults, warnings) : folded != null ? groupRowBadge(project, folded, pieceResults, hitResults, warnings) : row.kind === 'camera' ? camera : null;
					return <OutlineRow key={row.id} {...common} cx={cx} isRenaming={renaming === row.id} isHidden={hidden.includes(row.id)} badge={badge} />;
				})}
			</div>
		</section>
	);
};

interface TRowProps {
	row: TOutlineRow;
	isSelected: boolean;
	isInSelection: boolean;
	joinsTop: boolean;
	joinsBottom: boolean;
	actions: TRowActions;
}

interface TRowActions {
	onClick: (row: TOutlineRow, event: React.MouseEvent) => void;
	onContextMenu: (row: TOutlineRow, event: React.MouseEvent) => void;
	onToggle: (groupKey: string) => void;
}

/**
 * A piece's badge: like Xcode's navigator, only problems get one and on-time pieces stay quiet. The worst of its note's
 * own status, as a row has no dot to carry it, and its warning: a Problem red, a tip the amber triangle
 */
function pieceRowStatus(piece: TPiece, resolved: TResolvedPiece | undefined, hit: THitResult | undefined, warning: TPreflightIssue | undefined): TBadgeStatus | null {
	const own = soundsHit(piece.type ?? 'platform', tieOf(piece)) ? layerStatus(resolved?.status, hit) : resolved?.status === 'blocked' ? 'blocked' : null;
	return worstBadge([own, warning == null ? null : isTip(warning) ? 'tip' : 'problem']);
}

/** The worst badge of a Pattern's or Group's pieces, or a marble's, with what it's about for its tooltip */
function groupRowBadge(
	project: TProject,
	pieceIds: readonly string[],
	pieceResults: ReadonlyMap<string, TResolvedPiece>,
	hitResults: ReadonlyMap<string, THitResult>,
	warnings: ReadonlyMap<string, TPreflightIssue[]>
): { status: TBadgeStatus; label: string } | null {
	const badges = project.track.pieces.filter((piece) => pieceIds.includes(piece.id)).map((piece) => ({ piece, status: pieceRowStatus(piece, pieceResults.get(piece.id), hitResults.get(piece.id), warnings.get(piece.id)?.[0]) }));
	const status = worstBadge(badges.map((item) => item.status));
	if (status == null || status === 'onTime') return null;
	const worst = badges.find((item) => item.status === status);
	const warning = worst != null ? warnings.get(worst.piece.id)?.[0] : undefined;
	const label = (status === 'tip' || status === 'problem') && warning != null ? warning.title : `${worst?.piece.name ?? 'A piece'}: ${badgeStyles[status].label}`;
	return { status, label };
}

function canRename(row: TOutlineRow): boolean {
	return row.kind === 'marble' || row.kind === 'piece' || row.kind === 'title' || row.kind === 'decor' || (row.kind === 'light' && row.light != null) || (row.kind === 'patternGroup' && !isPatternGroup(row.group)) || (row.kind === 'decorGroup' && row.group.pattern == null);
}

/** Every row except pieces: the song, marbles, groups, the wall, lights, the camera, shots and titles */
const OutlineRow = React.memo(function OutlineRow(props: TRowProps & { cx: StudioCx; isRenaming: boolean; isHidden: boolean; badge?: { status: TBadgeStatus; label: string } | null }) {
	const { cx, row, isSelected, isInSelection, joinsTop, joinsBottom, isRenaming, isHidden, badge = null, actions } = props;
	const view = outlineRowView(row);

	function rename(value: string | null): void {
		cx.$renaming.set(null);
		if (value == null || value === view.label) return;
		if (row.kind === 'marble') cx.execute([{ type: 'updateMarble', marbleId: row.marble.id, patch: { name: value } }]);
		else if (row.kind === 'patternGroup') cx.execute([{ type: 'addGroup', group: { ...row.group, name: value } }]);
		else if (row.kind === 'decorGroup' && cx.project != null) cx.execute([{ type: 'updateFilm', film: { decorGroups: cx.project.film.decorGroups.map((group) => (group.id === row.group.id ? { ...group, name: value } : group)) } }]);
		else if (row.kind === 'title' && cx.project != null) cx.execute([{ type: 'updateFilm', film: { titles: cx.project.film.titles.map((title) => (title.id === row.title.id ? { ...title, name: value } : title)) } }]);
		else if (row.kind === 'light' && row.light != null && cx.project != null) cx.execute(updateLightCommands(cx.project, row.light.id, { name: value }));
	}

	return (
		<LayerRow
			id={row.id}
			depth={row.depth}
			isSelected={isSelected}
			isInSelection={isInSelection}
			joinsTop={joinsTop}
			joinsBottom={joinsBottom}
			isDimmed={isHidden}
			isOpen={view.isOpen}
			onToggle={'groupKey' in row ? () => actions.onToggle(row.groupKey) : undefined}
			icon={view.icon}
			label={view.label}
			title={view.title}
			isRenaming={isRenaming}
			onRename={rename}
			meta={
				view.time != null || view.help != null || view.subtitle != null || row.kind === 'group' || badge != null ? (
					<>
						{badge != null ? <StatusIcon status={badge.status} size={11} label={badge.label} /> : null}
						{view.subtitle != null ? <span className="max-w-[112px] truncate">{view.subtitle}</span> : null}
						{view.help != null ? (
							// The ? explains the group without selecting it
							<span className="inline-flex" onClick={(event) => event.stopPropagation()}>
								<HelpTip text={view.help} />
							</span>
						) : null}
						{view.time != null ? <span>{formatTime(view.time)}</span> : null}
					</>
				) : undefined
			}
			actions={
				row.kind === 'marble' || row.kind === 'wall' || row.kind === 'title' ? (
					<RowToggle label={isHidden ? 'Show' : 'Hide'} isOn={isHidden} onClick={() => cx.toggleHidden(row.id)}>
						{isHidden ? <EyeOff size={12} strokeWidth={1.8} /> : <Eye size={12} strokeWidth={1.8} />}
					</RowToggle>
				) : undefined
			}
			onClick={(event) => actions.onClick(row, event)}
			onDoubleClick={() => {
				if (canRename(row)) cx.$renaming.set(row.id);
			}}
			onContextMenu={(event) => actions.onContextMenu(row, event)}
			colorInput={rowColorInput(cx, row)}
		/>
	);
});

/** Icon, name, fold state and quiet time of a row */
function outlineRowView(row: TOutlineRow): { icon: React.ReactNode; label: string; title?: string; subtitle?: string | undefined; help?: string; isOpen?: boolean; time?: number } {
	switch (row.kind) {
		case 'scene':
			return { icon: <Globe size={14} strokeWidth={1.75} />, label: 'Scene', title: 'The film as a whole: Gravity in Track, the theme and Format in Film' };
		case 'song': {
			const isRecording = row.source.path != null && row.source.kind === 'audio';
			return {
				icon: isRecording ? <AudioLines size={14} strokeWidth={1.75} /> : <Music size={14} strokeWidth={1.75} />,
				label: row.label,
				title: row.source.path == null ? 'Song · Backing' : isRecording ? `Song · Recording · ${row.source.name}` : `Song · MIDI · ${row.source.name}`,
				...(row.label !== row.source.name ? { subtitle: row.source.name } : {})
			};
		}
		case 'marble':
			return { icon: <span className="mm-layer-chip" style={{ background: row.marble.labelColor }} />, label: row.marble.name, isOpen: row.hasChildren ? row.isOpen : undefined };
		case 'group':
			return { icon: <Folder size={14} strokeWidth={1.75} />, label: row.label, help: row.help, isOpen: row.isOpen };
		case 'patternGroup':
			return { icon: <GroupIcon group={row.group} />, label: row.group.name, title: isPatternGroup(row.group) ? `${row.group.name}: a live Pattern; Flatten to edit its pieces one by one` : `${row.group.name}: a Group`, isOpen: row.hasChildren ? row.isOpen : undefined };
		case 'decorGroup':
			return { icon: <GroupIcon group={row.group} />, label: row.group.name, title: row.group.pattern != null ? `${row.group.name}: a live Pattern; Flatten to edit its items one by one` : `${row.group.name}: a Group`, isOpen: row.hasChildren ? row.isOpen : undefined };
		case 'wall':
			return { icon: <BrickWall size={14} strokeWidth={1.75} style={{ color: row.labelColor }} />, label: 'Wall' };
		case 'light':
			return { icon: row.light == null ? <Sun size={14} strokeWidth={1.75} /> : <Lightbulb size={14} strokeWidth={1.75} />, label: row.label };
		case 'camera':
			return { icon: <Video size={14} strokeWidth={1.75} />, label: 'Camera', isOpen: row.hasChildren ? row.isOpen : undefined };
		case 'shot':
			return { icon: <Bookmark size={13} strokeWidth={1.75} />, label: 'Shot', time: row.shot.time };
		case 'title':
			return { icon: <Type size={14} strokeWidth={1.75} style={{ color: row.title.labelColor }} />, label: row.title.name ?? row.title.text };
		case 'piece':
			return { icon: null, label: row.piece.name ?? '' };
		case 'decor':
			return { icon: row.decor.text != null ? <Type size={14} strokeWidth={1.75} style={{ color: row.decor.labelColor }} /> : <Sparkles size={14} strokeWidth={1.75} style={{ color: row.decor.labelColor }} />, label: row.decor.name };
		case 'madeInBlender':
			return { icon: <Box size={14} strokeWidth={1.75} />, label: row.name, title: 'Made in Blender' };
	}
}

/** A Decor layer: its eye and, when a marble's path crosses it, the amber badge the inspector explains */
const DecorRow = React.memo(function DecorRow(props: TRowProps & { cx: StudioCx; isRenaming: boolean; tip: string | undefined }) {
	const { cx, row, isSelected, isInSelection, joinsTop, joinsBottom, isRenaming, tip, actions } = props;
	const view = outlineRowView(row);
	const project = cx.project;
	const isHidden = project != null && (row.kind === 'decor' ? row.decor.hidden === true : row.kind === 'madeInBlender' && madeInBlenderLayer(project.film, row.name).hidden === true);

	function toggleHidden(): void {
		if (project == null) return;
		if (row.kind === 'decor') cx.execute(updateDecorCommands(project, [row.decor.id], { hidden: !isHidden }));
		else if (row.kind === 'madeInBlender') cx.execute(madeInBlenderCommands(project, row.name, { hidden: isHidden ? null : true }));
	}

	return (
		<LayerRow
			id={row.id}
			depth={row.depth}
			isSelected={isSelected}
			isInSelection={isInSelection}
			joinsTop={joinsTop}
			joinsBottom={joinsBottom}
			isDimmed={isHidden}
			icon={view.icon}
			label={view.label}
			title={view.title}
			isRenaming={isRenaming}
			onRename={(value) => {
				cx.$renaming.set(null);
				if (row.kind === 'decor' && project != null && value != null && value !== row.decor.name) cx.execute(updateDecorCommands(project, [row.decor.id], { name: value }));
			}}
			meta={
				tip != null ? (
					<StatusIcon status="tip" size={11} label={tip} />
				) : undefined
			}
			actions={
				<RowToggle label={isHidden ? 'Show' : 'Hide'} isOn={isHidden} onClick={toggleHidden}>
					{isHidden ? <EyeOff size={12} strokeWidth={1.8} /> : <Eye size={12} strokeWidth={1.8} />}
				</RowToggle>
			}
			onClick={(event) => actions.onClick(row, event)}
			onDoubleClick={() => {
				if (canRename(row)) cx.$renaming.set(row.id);
			}}
			onContextMenu={(event) => actions.onContextMenu(row, event)}
			colorInput={rowColorInput(cx, row)}
		/>
	);
});

/** The color input over a row's icon or dot, on the layers that have a color */
function rowColorInput(cx: StudioCx, row: TOutlineRow): React.ReactNode {
	switch (row.kind) {
		case 'marble':
			return <LabelColorInput cx={cx} color={row.marble.labelColor} name={row.marble.name} commandsFor={(labelColor) => [{ type: 'updateMarble', marbleId: row.marble.id, patch: { labelColor } }]} />;
		case 'title':
			return <LabelColorInput cx={cx} color={row.title.labelColor} name={row.title.name ?? 'Title'} commandsFor={(color) => layerLabelCommands(cx, row.title, color)} />;
		case 'decor':
			return (
				<LabelColorInput
					cx={cx}
					color={row.decor.labelColor}
					name={row.decor.name ?? 'Decor'}
					commandsFor={(color) => {
						const selected = selectedDecorIds(cx.$selection.get());
						return decorLabelCommands(cx, selected.includes(row.decor.id) ? selected : [row.decor.id], color);
					}}
				/>
			);
		default:
			return null;
	}
}

const PieceRow = React.memo(function PieceRow(
	props: TRowProps & {
		cx: StudioCx;
		piece: TPiece;
		isRenaming: boolean;
		isHidden: boolean;
		isLocked: boolean;
		status: TBadgeStatus | null;
		/** What the warning badge is about, in its own words, when it is the run's and not the note's */
		issue: string | undefined;
		hitTime: number | undefined;
	}
) {
	const { cx, row, piece, isSelected, isInSelection, joinsTop, joinsBottom, isRenaming, isHidden, isLocked, status, issue, hitTime, actions } = props;
	const type = piece.type ?? 'platform';
	const name = piece.name ?? type;
	const link = tieOf(piece);
	const isLinked = soundsHit(type, link);
	// A piece that follows a moment names it, as the inspector header does: "Moves with Marble 1 at 0:03.2"
	const project = cx.project;
	const attach = link != null && !isLinked && project != null ? attachState(project, piece) : null;
	const followLabel =
		attach?.kind === 'anchored' ? `Moves with ${project?.marbles.find((marble) => marble.id === attach.marbleId)?.name ?? 'a marble'} at ${formatTime(attach.time)}` : null;
	const isProblem = status != null && status !== 'onTime';

	return (
		<LayerRow
			id={piece.id}
			depth={row.depth}
			isSelected={isSelected}
			isInSelection={isInSelection}
			joinsTop={joinsTop}
			joinsBottom={joinsBottom}
			isDimmed={isHidden}
			icon={
				<span className="contents" style={{ color: piece.labelColor }}>
					<PieceIcon type={type} size={14} />
				</span>
			}
			label={name}
			isRenaming={isRenaming}
			onRename={(value) => {
				cx.$renaming.set(null);
				if (value != null && value !== name) cx.execute([{ type: 'addPiece', piece: { ...piece, name: value } }]);
			}}
			// A linked piece reads by its hit time; an anchored one says it only follows the marble
			meta={
				<>
					{isProblem ? <StatusIcon status={status} size={11} label={status === 'tip' || status === 'problem' ? issue : undefined} /> : null}
					{followLabel != null ? (
						<span className="inline-flex" title={followLabel} aria-label={followLabel} role="img">
							<Anchor size={11} strokeWidth={1.8} aria-hidden />
						</span>
					) : null}
					{/* A problem's badge takes the time's place, so the name keeps its room */}
					{isLinked && hitTime != null && !isProblem ? <span>{formatTime(hitTime)}</span> : null}
				</>
			}
			actions={
				<>
					<RowToggle label={isLocked ? 'Unlock' : 'Lock'} isOn={isLocked} onClick={() => cx.toggleLocked(piece.id)}>
						{isLocked ? <Lock size={12} strokeWidth={1.8} /> : <LockOpen size={12} strokeWidth={1.8} />}
					</RowToggle>
					<RowToggle label={isHidden ? 'Show' : 'Hide'} isOn={isHidden} onClick={() => cx.toggleHidden(piece.id)}>
						{isHidden ? <EyeOff size={12} strokeWidth={1.8} /> : <Eye size={12} strokeWidth={1.8} />}
					</RowToggle>
				</>
			}
			onClick={(event) => actions.onClick(row, event)}
			onDoubleClick={() => cx.$renaming.set(piece.id)}
			onContextMenu={(event) => actions.onContextMenu(row, event)}
			colorInput={<LabelColorInput cx={cx} color={piece.labelColor} name={name} commandsFor={(color) => layerLabelCommands(cx, piece, color)} />}
		/>
	);
});

/** Eye and lock buttons in the row's reserved slot: they show on row hover and stay when on, like Figma's layer toggles */
const RowToggle: React.FC<{ label: string; isOn: boolean; onClick: () => void; children: React.ReactNode }> = (props) => {
	const { label, isOn, onClick, children } = props;
	return (
		<button
			className="mm-layer-toggle"
			data-on={isOn}
			title={label}
			aria-label={label}
			onClick={(event) => {
				event.stopPropagation();
				onClick();
			}}
			onDoubleClick={(event) => event.stopPropagation()}
			tabIndex={-1}
			type="button"
		>
			{children}
		</button>
	);
};

const TOUCHED_ROW_DELAY_MS = 30;

/** Marks the rows of what an agent's edit just changed, on the elements directly, so the list doesn't render for it */
function useAgentTouchedRows(cx: StudioCx, treeRef: React.RefObject<HTMLDivElement | null>): void {
	React.useEffect(() => {
		let timer: number | undefined;
		const stop = cx.mcp.presence.$touched.listen(() => {
			// A new layer's row comes with the render that follows its edit
			window.clearTimeout(timer);
			timer = window.setTimeout(() => {
				const keys = new Set(cx.mcp.presence.$touched.get().map((item) => item.key));
				treeRef.current?.querySelectorAll<HTMLElement>('.mm-layer').forEach((row) => {
					const id = row.dataset['id'];
					row.toggleAttribute('data-agent-touched', id != null && keys.has(id));
				});
			}, TOUCHED_ROW_DELAY_MS);
		});
		return () => {
			window.clearTimeout(timer);
			stop();
		};
	}, [cx, treeRef]);
}

const LayerRow: React.FC<TLayerRowProps> = (props) => {
	const { id, depth, isSelected, isInSelection = false, joinsTop, joinsBottom, isDimmed = false, isOpen, onToggle, icon, colorInput, label, title, isRenaming, onRename, meta, actions, onClick, onDoubleClick, onContextMenu } = props;
	return (
		<div
			role="treeitem"
			aria-selected={isSelected}
			aria-expanded={isOpen}
			aria-level={depth + 1}
			className="mm-layer"
			data-id={id}
			data-selected={isSelected}
			data-in-selection={isInSelection}
			data-join-top={joinsTop}
			data-join-bottom={joinsBottom}
			data-dimmed={isDimmed}
			title={title}
			style={{ paddingLeft: 4 + depth * 16 }}
			onClick={onClick}
			onDoubleClick={onDoubleClick}
			onContextMenu={onContextMenu}
		>
			{isOpen != null ? (
				<button
					className="mm-layer-disclosure"
					data-open={isOpen}
					aria-label={isOpen ? 'Collapse' : 'Expand'}
					onClick={(event) => {
						event.stopPropagation();
						onToggle?.();
					}}
					onDoubleClick={(event) => event.stopPropagation()}
					tabIndex={-1}
					type="button"
				>
					<ChevronRight size={12} strokeWidth={2} />
				</button>
			) : (
				<span className="mm-layer-disclosure" />
			)}
			<span className="mm-layer-icon" data-colorable={colorInput != null}>
				{icon}
				{colorInput}
			</span>
			{isRenaming ? <RenameField value={label} onDone={onRename} /> : <span className="mm-layer-name">{label}</span>}
			{meta != null ? <span className="mm-layer-meta">{meta}</span> : null}
			{actions != null ? <span className="mm-layer-actions">{actions}</span> : null}
		</div>
	);
};

interface TLayerRowProps {
	id: string;
	depth: number;
	isSelected: boolean;
	/** Inside a selected group */
	isInSelection?: boolean;
	/** The highlight continues into the row above or below, so it reads as one block */
	joinsTop: boolean;
	joinsBottom: boolean;
	isDimmed?: boolean;
	/** Undefined for rows without children */
	isOpen?: boolean;
	onToggle?: () => void;
	icon: React.ReactNode;
	label: string;
	title?: string;
	isRenaming: boolean;
	onRename: (value: string | null) => void;
	/** Quiet trailing information, always visible and never moved by hover */
	meta?: React.ReactNode;
	/** Hover actions; their slot at the row's right edge is reserved, so showing them moves nothing */
	actions?: React.ReactNode;
	onClick: (event: React.MouseEvent) => void;
	onDoubleClick: () => void;
	onContextMenu: (event: React.MouseEvent) => void;
	/** Clicking the icon or dot opens the layer's Label Color */
	/** The system color picker over the icon, on a layer that has a color */
	colorInput?: React.ReactNode;
}
