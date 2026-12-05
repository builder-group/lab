import { useCompute } from 'feature-react/state';
import React from 'react';
import {
	CopyIcon,
	LinkIcon,
	MenuItem,
	MenuSeparator,
	PanelTopOpenIcon,
	PLACE_ICONS,
	PointerMenu,
	StarIcon,
	StarOffIcon,
	Trash2Icon,
	tryOrTell
} from '@/components';
import { moveToTrash, nodeOf, useWorkspace, type TOpenMode } from '../../workspace';

/**
 * A row's or a card's menu, opened by right-clicking it or a click on a table row's handle, as Notion's: open it as
 * its view does, with that place's icon as the row's Open shows it, in the side peek or in a new tab, add it to
 * Favorites, copy its link, duplicate it and move it to Trash. On a row among selected rows it acts on all of them,
 * offering what fits several.
 */
export const RowMenu: React.FC<TRowMenuProps> = (props) => {
	const { target, onClose, onOpen, openAs } = props;
	const workspace = useWorkspace();
	const paths = target?.paths ?? [];
	const [first] = paths;
	const isOne = paths.length === 1 && first != null;
	const isFavorite = useCompute(
		workspace.tree.$favorites,
		(list) => first != null && list.includes(first),
		[first]
	);
	return (
		<PointerMenu at={target} onClose={onClose} className="w-(--w-menu-sm)">
			{isOne ? (
				<>
					<MenuItem onClick={() => onOpen(first)}>
						<openAs.icon />
						Open
					</MenuItem>
					<MenuItem onClick={() => workspace.peekPage(first)}>
						<PLACE_ICONS.side_peek />
						Open in side peek
					</MenuItem>
					<MenuItem onClick={() => workspace.tabs.open(first, 'new-tab')}>
						<PanelTopOpenIcon />
						Open in new tab
					</MenuItem>
					<MenuSeparator />
					<MenuItem
						onClick={() =>
							void tryOrTell("Couldn't change Favorites", () =>
								workspace.settings.setFavorite(first, !isFavorite)
							)
						}
					>
						{isFavorite ? <StarOffIcon /> : <StarIcon />}
						{isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}
					</MenuItem>
					<MenuItem onClick={() => workspace.copyLink(first)}>
						<LinkIcon />
						Copy link
					</MenuItem>
				</>
			) : null}
			<MenuItem
				onClick={() =>
					void tryOrTell(`Couldn't duplicate ${isOne ? 'the page' : 'the pages'}`, async () => {
						for (const path of paths) {
							await workspace.pages.duplicate(path, false);
						}
					})
				}
			>
				<CopyIcon />
				Duplicate
			</MenuItem>
			<MenuSeparator />
			<MenuItem
				intent="error"
				onClick={() => void moveToTrash(workspace, ...paths.map((path) => nodeOf(workspace, path)))}
			>
				<Trash2Icon />
				Move to Trash
			</MenuItem>
		</PointerMenu>
	);
};

interface TRowMenuProps {
	target: TRowMenuTarget | null;
	onClose: () => void;
	/** Opens a row as its view does */
	onOpen: (path: string) => void;
	/** Where `onOpen` opens it, whose icon Open shows */
	openAs: TOpenMode;
}

/** The rows a menu acts on, and where it opens */
export interface TRowMenuTarget {
	paths: string[];
	x: number;
	y: number;
}

/**
 * The menu's target while it is open, and what opens it: from a right-click on the rows given, at the pointer, or at
 * a point, such as below a row's handle
 */
export function useRowMenu(): {
	target: TRowMenuTarget | null;
	open: (event: React.MouseEvent, paths: string[]) => void;
	openAt: (paths: string[], x: number, y: number) => void;
	close: () => void;
} {
	const [target, setTarget] = React.useState<TRowMenuTarget | null>(null);
	const open = React.useCallback((event: React.MouseEvent, paths: string[]): void => {
		event.preventDefault();
		setTarget({ paths, x: event.clientX, y: event.clientY });
	}, []);
	const openAt = React.useCallback(
		(paths: string[], x: number, y: number): void => setTarget({ paths, x, y }),
		[]
	);
	const close = React.useCallback(() => setTarget(null), []);
	return { target, open, openAt, close };
}
