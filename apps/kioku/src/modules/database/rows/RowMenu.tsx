import { useCompute } from 'feature-react/state';
import React from 'react';
import {
	CopyIcon,
	CornerUpRightIcon,
	EmojiPicker,
	LinkIcon,
	PanelTopOpenIcon,
	PointerActionMenu,
	Popover,
	PopoverContent,
	SmileIcon,
	StarIcon,
	StarOffIcon,
	Trash2Icon,
	tryOrTell,
	type TAction
} from '@/components';
import { PLACE_ICONS } from '@/ui';
import {
	openTargetOf,
	propertyChange,
	useWorkspace,
	type TOpenMode,
	type TOpenPress
} from '../../workspace';
import { useIsViewReadOnly } from '../read-only';

/**
 * A row's or a card's menu, opened by right-clicking it or a click on a table row's handle, as Notion's: open it as its
 * view does, with that place's icon as the row's Open shows it, in the side peek, or as a full page where its view
 * opens the side peek, or in a new tab, add it to Favorites, edit its icon, copy its link, duplicate it, move it to
 * another page or database, as the page menu's Move to… does, and move it to Trash. On a row among selected rows it
 * acts on all of them, offering what fits several: Duplicate, Move to…, Copy links and Move to Trash, each one step
 * for ⌘Z. Notion's Edit property and Comment stay out: a row's values are
 * edited in its cells, and one person has no comments. It is an `ActionMenu`, the page menu's, its search first, as
 * every handle's menu is.
 */
export const RowMenu: React.FC<TRowMenuProps> = (props) => {
	const { target, onClose, onOpen, onTrash, openAs } = props;
	const workspace = useWorkspace();
	const isReadOnly = useIsViewReadOnly();
	const paths = target?.paths ?? [];
	const [first] = paths;
	const isOne = paths.length === 1 && first != null;
	const isFavorite = useCompute(
		workspace.tree.$favorites,
		(list) => first != null && list.includes(first),
		[first]
	);
	// The row whose icon Edit icon picks, at the point the menu opened, as the menu closes
	const [editingIcon, setEditingIcon] = React.useState<TRowMenuTarget | null>(null);
	const groups: TAction[][] = [
		isOne
			? [
					{ id: 'open', label: 'Open', icon: openAs.icon, run: (press) => onOpen(first, press) },
					openAs.mode === 'side_peek'
						? {
								id: 'full-page',
								label: 'Open as full page',
								icon: PLACE_ICONS.full_page,
								run: (press) => workspace.tabs.open(first, openTargetOf(press))
							}
						: {
								id: 'peek',
								label: 'Open in side peek',
								icon: PLACE_ICONS.side_peek,
								run: () => workspace.peekPage(first)
							},
					{
						id: 'new-tab',
						label: 'Open in new tab',
						icon: PanelTopOpenIcon,
						run: () => workspace.tabs.open(first, 'new-tab')
					}
				]
			: [],
		[
			...(isOne
				? [
						{
							id: 'favorite',
							label: isFavorite ? 'Remove from Favorites' : 'Add to Favorites',
							icon: isFavorite ? StarOffIcon : StarIcon,
							run: () =>
								void tryOrTell("Couldn't change Favorites", () =>
									workspace.settings.setFavorite(first, !isFavorite)
								)
						},
						{
							id: 'icon',
							label: 'Edit icon',
							icon: SmileIcon,
							// The picker opens once the menu has closed and given focus back, which would close it at once
							run: () => window.setTimeout(() => setEditingIcon(target), PICKER_DELAY)
						},
						{
							id: 'link',
							label: 'Copy link',
							icon: LinkIcon,
							run: () => workspace.copyLink(first)
						}
					]
				: []),
			{
				id: 'duplicate',
				label: 'Duplicate',
				icon: CopyIcon,
				run: () =>
					void tryOrTell(`Couldn't duplicate ${isOne ? 'the page' : 'the pages'}`, () =>
						// One step for ⌘Z, however many
						workspace.history.action(async () => {
							for (const path of paths) {
								await workspace.pages.duplicate(path, false);
							}
						})
					)
			},
			// The page menu's Move to…, through the one request its dialog answers
			{
				id: 'move',
				label: 'Move to…',
				icon: CornerUpRightIcon,
				run: () => workspace.$moving.set(paths)
			},
			...(isOne
				? []
				: [
						{
							id: 'links',
							label: 'Copy links',
							icon: LinkIcon,
							run: () => workspace.copyLinks(paths)
						}
					])
		],
		[
			{
				id: 'trash',
				label: 'Move to Trash',
				icon: Trash2Icon,
				isDanger: true,
				run: () => onTrash(paths)
			}
		]
	];
	return (
		<>
			<RowIconPicker at={editingIcon} onClose={() => setEditingIcon(null)} />
			{/* The block menu's and the page menu's, with "Search actions…" first: one menu for every handle */}
			<PointerActionMenu
				label="Row actions"
				groups={
					isReadOnly
						? groups.map((group) => group.filter((action) => READS.has(action.id)))
						: groups
				}
				at={target}
				onClose={onClose}
				className="w-(--w-menu-sm)"
			/>
		</>
	);
};

// What is left while nothing can change, see `useIsViewReadOnly`
const READS = new Set(['open', 'peek', 'new-tab', 'link']);

// Longer than the menu's closing
const PICKER_DELAY = 150;

/** The emoji picker for a row's `icon:`, at the point its menu opened, as the page's own icon has it */
const RowIconPicker: React.FC<{ at: TRowMenuTarget | null; onClose: () => void }> = (props) => {
	const { at, onClose } = props;
	const workspace = useWorkspace();
	const path = at?.paths[0];
	const anchor = React.useMemo(
		() => (at == null ? null : { getBoundingClientRect: () => new DOMRect(at.x, at.y, 0, 0) }),
		[at]
	);
	const setIcon = (value: string | null): void => {
		onClose();
		if (path == null) {
			return;
		}
		const shown = { icon: workspace.tree.$icons.get()[path]?.value ?? null };
		void tryOrTell("Couldn't change the icon", () =>
			workspace.content.setProperties(path, propertyChange('icon', value), shown)
		);
	};
	return (
		<Popover
			open={at != null}
			opener={at?.owner ?? null}
			onOpenChange={(isOpen) => !isOpen && onClose()}
		>
			<PopoverContent anchor={anchor} aria-label="Icon" className="p-0">
				<EmojiPicker
					onPick={setIcon}
					onRemove={
						path != null && workspace.tree.$icons.get()[path] != null
							? () => setIcon(null)
							: undefined
					}
				/>
			</PopoverContent>
		</Popover>
	);
};

interface TRowMenuProps {
	target: TRowMenuTarget | null;
	onClose: () => void;
	/** Opens a row as its view does */
	onOpen: (path: string, press?: TOpenPress) => void;
	/** Moves rows to Trash */
	onTrash: (paths: string[]) => void;
	/** Where `onOpen` opens it, whose icon Open shows */
	openAs: TOpenMode;
}

/** The rows a menu acts on, where it opens, and the row or card it belongs to, marked while it is open */
export interface TRowMenuTarget {
	paths: string[];
	x: number;
	y: number;
	owner: Element | null;
}

/**
 * The menu's target while it is open, and what opens it: from a right-click on the rows given, at the pointer, or at
 * a point, such as below a row's handle
 */
export function useRowMenu(): {
	target: TRowMenuTarget | null;
	open: (event: React.MouseEvent, paths: string[], owner: Element | null) => void;
	/** Opens it at a point, belonging to `owner`, such as the row's ⋮⋮, a press on which closes it */
	openAt: (paths: string[], x: number, y: number, owner: Element) => void;
	close: () => void;
} {
	const [target, setTarget] = React.useState<TRowMenuTarget | null>(null);
	const open = React.useCallback(
		(event: React.MouseEvent, paths: string[], owner: Element | null): void => {
			event.preventDefault();
			setTarget({ paths, x: event.clientX, y: event.clientY, owner });
		},
		[]
	);
	const openAt = React.useCallback(
		(paths: string[], x: number, y: number, owner: Element): void =>
			setTarget({ paths, x, y, owner }),
		[]
	);
	const close = React.useCallback(() => setTarget(null), []);
	return { target, open, openAt, close };
}
