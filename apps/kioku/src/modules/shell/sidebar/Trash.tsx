import { useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	Button,
	EmptyState,
	FileTextIcon,
	IconButton,
	Popover,
	PopoverContent,
	SearchField,
	Table2Icon,
	tellError,
	toasts,
	Trash2Icon,
	tryOrTell,
	Undo2Icon
} from '@/components';
import { commands, DATABASE_FILE, type TrashItem } from '@/environment';
import { useNow } from '@/hooks';
import { rankMatch, relativeTime } from '@/lib';
import {
	pageAncestors,
	titleOrUntitled,
	useIsReadOnly,
	useWorkspace,
	type TAncestorFiles
} from '../../workspace';
import type { ShellCx } from '../ShellCx';

/**
 * Notion's Trash: a popover beside the sidebar's foot, opened from the workspace menu or ⌘K, as tall as its list up to
 * 480, with a search field and the deleted pages, newest first, each with where it was and when, Restore and Delete forever. A row opens the
 * deletion in the Versions tab, where the page reads as it was. Nothing is held in a trash folder: Rust reads the list
 * from history and the changes not in a version yet, see docs/decisions/trash-from-history.md.
 */
export const Trash: React.FC<{ shell: ShellCx; anchor: React.RefObject<HTMLElement | null> }> = (
	props
) => {
	const { shell, anchor } = props;
	const isOpen = useFeatureState(shell.$isTrashOpen);
	return (
		// Opened from a menu's row or ⌘K
		<Popover open={isOpen} opener={null} onOpenChange={(open) => shell.$isTrashOpen.set(open)}>
			<PopoverContent
				anchor={anchor}
				side="right"
				align="end"
				sideOffset={8}
				aria-label="Trash"
				// size: the trash's popover at most Notion's height, its list scrolling inside
				className="flex max-h-[min(480px,70dvh)] w-(--w-popover) flex-col gap-0 overflow-hidden p-0"
			>
				{isOpen ? (
					<TrashList
						initialQuery={shell.$trashQuery.get()}
						onClose={() => shell.$isTrashOpen.set(false)}
					/>
				) : null}
			</PopoverContent>
		</Popover>
	);
};

const TrashList: React.FC<{ initialQuery: string; onClose: () => void }> = (props) => {
	const { initialQuery, onClose } = props;
	const workspace = useWorkspace();
	const [items, setItems] = React.useState<TrashItem[] | null>(null);
	const [query, setQuery] = React.useState(initialQuery);
	// The row asking whether to delete forever, by its key
	const [confirming, setConfirming] = React.useState<string | null>(null);
	const now = useNow(30_000);

	const load = React.useCallback(
		() =>
			commands.trashItems(workspace.root).then(setItems, (error: unknown) => {
				setItems([]);
				tellError("Couldn't read Trash", error);
			}),
		[workspace]
	);
	React.useEffect(() => {
		void load();
	}, [load]);

	const shown = React.useMemo(() => {
		if (items == null || query.trim() === '') {
			return items ?? [];
		}
		// Newest first, like Notion's results, with the title or where it was matching
		return items.filter(
			(item) =>
				rankMatch(titleOf(item), query) != null ||
				rankMatch(whereOf(item, workspace.tree), query) != null
		);
	}, [items, query, workspace]);

	const restore = async (item: TrashItem): Promise<void> => {
		const ok = await tryOrTell(`Couldn't restore “${titleOf(item)}”`, async () => {
			const restored = await workspace.pages.restoreFromTrash(item);
			const where = whereOf(item, workspace.tree);
			toasts.add({
				title: `Restored “${titleOf(item)}”`,
				description: restored.isMoved
					? `${where} is gone, so it is at the top level now.`
					: undefined,
				type: 'success'
			});
		});
		if (ok) {
			onClose();
		} else {
			void load();
		}
	};

	const deleteForever = async (item: TrashItem): Promise<void> => {
		setConfirming(null);
		await tryOrTell(`Couldn't delete “${titleOf(item)}” forever`, () =>
			commands.deleteForever(workspace.root, item.path, item.version)
		);
		void load();
	};

	const open = (item: TrashItem): void => {
		const main = item.isDatabase ? `${item.path}/${DATABASE_FILE}` : item.path;
		if (item.version != null) {
			workspace.tabs.openReview({
				kind: 'version',
				id: item.version,
				path: main,
				message: item.message ?? ''
			});
		} else {
			workspace.tabs.openReview({ kind: 'change', path: main });
		}
		onClose();
	};

	return (
		<>
			<div className="shrink-0 p-(--menu-inset) pb-1">
				<SearchField
					autoFocus
					placeholder="Search pages in Trash"
					aria-label="Search pages in Trash"
					value={query}
					onChange={(e) => setQuery(e.target.value)}
				/>
			</div>
			<div
				role="list"
				aria-label="Deleted pages"
				className="min-h-0 flex-1 overflow-y-auto px-(--menu-inset) pb-(--menu-inset)"
			>
				{items == null ? (
					<EmptyState variant="default" isLoading />
				) : shown.length === 0 ? (
					<EmptyState
						variant="default"
						title={items.length === 0 ? 'No deleted pages yet' : 'No results'}
					/>
				) : (
					shown.map((item) => {
						const key = keyOf(item);
						return (
							<TrashRow
								key={key}
								item={item}
								now={now}
								isConfirming={confirming === key}
								onOpen={() => open(item)}
								onRestore={() => void restore(item)}
								onDelete={() => setConfirming(key)}
								onConfirm={() => void deleteForever(item)}
								onCancel={() => setConfirming(null)}
							/>
						);
					})
				)}
			</div>
			<p className="border-separator text-subtle shrink-0 border-t-[0.5px] px-3 py-2 text-xs text-pretty">
				Versions keep every page saved before it was deleted. Delete forever takes it off this list.
			</p>
		</>
	);
};

const TrashRow: React.FC<TTrashRowProps> = (props) => {
	const { item, now, isConfirming, onOpen, onRestore, onDelete, onConfirm, onCancel } = props;
	const workspace = useWorkspace();
	const isReadOnly = useIsReadOnly();
	const title = titleOf(item);
	const Icon = item.isDatabase ? Table2Icon : FileTextIcon;
	if (isConfirming) {
		return (
			<div
				role="listitem"
				aria-label={title}
				className="bg-fill-subtle flex min-h-(--row-2-h) items-center gap-2 rounded px-2 py-1.5"
			>
				<span className="min-w-0 flex-1 text-sm">
					Delete <span className="font-medium">{title}</span> forever?
				</span>
				<Button variant="ghost" onClick={onCancel}>
					Cancel
				</Button>
				<Button variant="default" intent="error" autoFocus onClick={onConfirm}>
					Delete forever
				</Button>
			</div>
		);
	}
	return (
		<div
			role="listitem"
			aria-label={title}
			className="group/trash hover:bg-fill-hover flex min-h-(--row-2-h) items-center gap-2 rounded px-2 py-1.5"
		>
			<Button
				variant="bare"
				size="auto"
				onClick={onOpen}
				className="focus-visible:outline-ring-inset flex min-w-0 flex-1 items-start justify-start gap-2 text-left"
			>
				<Icon className="text-faint size-icon-row mt-0.5 shrink-0" />
				<span className="flex min-w-0 flex-col">
					<span className="text-base-content label-fade text-sm font-medium">{title}</span>
					<span className="text-subtle truncate text-xs">
						{detailOf(item, now, workspace.tree)}
					</span>
				</span>
			</Button>
			{isReadOnly ? null : (
				<>
					<IconButton label="Restore" onClick={onRestore}>
						<Undo2Icon />
					</IconButton>
					<IconButton label="Delete forever" onClick={onDelete}>
						<Trash2Icon />
					</IconButton>
				</>
			)}
		</div>
	);
};

interface TTrashRowProps {
	item: TrashItem;
	now: number;
	isConfirming: boolean;
	onOpen: () => void;
	onRestore: () => void;
	onDelete: () => void;
	onConfirm: () => void;
	onCancel: () => void;
}

function keyOf(item: TrashItem): string {
	return `${item.version ?? ''}\u0000${item.path}`;
}

/** The title it had when it went, shown as a page's is */
function titleOf(item: TrashItem): string {
	return titleOrUntitled(item.title);
}

/**
 * Where it was, like Notion's line under a deleted page: the pages and databases above it by their titles, as a
 * breadcrumb names them, such as a row's database, and a folder gone since by its name; nothing at the top level
 */
function whereOf(item: TrashItem, files: TAncestorFiles): string {
	return pageAncestors(item.path, files)
		.map((ancestor) => ancestor.title)
		.join(' / ');
}

/** Where it was, then who deleted it and when */
function detailOf(item: TrashItem, now: number, files: TAncestorFiles): string {
	const when = item.deletedAt != null ? relativeTime(item.deletedAt * 1000, now) : null;
	const by =
		item.agent != null ? `by ${item.agent}` : item.isOutside ? 'Deleted outside Kioku' : null;
	const inside =
		item.pagesInside > 0
			? `${item.pagesInside} ${item.pagesInside === 1 ? 'page' : 'pages'} inside`
			: null;
	return [whereOf(item, files) || null, [by, when].filter(Boolean).join(' '), inside]
		.filter((part) => part != null && part !== '')
		.join(' · ');
}
