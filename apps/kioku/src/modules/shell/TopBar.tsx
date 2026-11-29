import { useCompute, useFeatureState } from 'feature-react/state';
import {
	ChevronRight,
	Copy,
	CornerUpRight,
	Ellipsis,
	FolderOpen,
	History,
	Link2,
	PanelTopOpen,
	Star,
	Trash2
} from 'lucide-react';
import React from 'react';
import {
	Button,
	IconButton,
	Menu,
	MenuContent,
	MenuItem,
	MenuSeparator,
	MenuTrigger,
	Tooltip,
	tryOrTell
} from '@/components';
import { commands, isNative, type LastEdit } from '@/environment';
import { cn, relativeTime, useNow } from '@/lib';
import { openLatestEdit } from '../source-control';
import {
	findNode,
	openTargetOf,
	pageAncestors,
	PageIcon,
	pageTitle,
	useWorkspace,
	type TTreeKind
} from '../workspace';
import { copyText, deleteWithUndo, nodeOf } from './page-actions';
import type { ShellCx } from './ShellCx';

/**
 * Where the open page is, like Notion's top bar: its parents, each with its icon and opening it on a click, then
 * the page itself. Plain folders, such as Journal, show but open nothing. With `trailing`, such as "Changes" for a
 * review of the page, the page opens on a click too and `trailing` ends the crumbs.
 */
export const Breadcrumb: React.FC<{ path: string; trailing?: string }> = (props) => {
	const { path, trailing } = props;
	const workspace = useWorkspace();
	const tree = useFeatureState(workspace.$tree);
	const ancestors = pageAncestors(path, tree, (p) => workspace.exists(p));
	const kind: TTreeKind =
		findNode(tree, path)?.kind ?? (path.endsWith('.md') ? 'page' : 'database');
	const crumbs = [
		...ancestors.map((a) => ({ ...a, icon: a.target ?? a.folder, companion: a.folder })),
		{
			folder: path,
			title: pageTitle(path),
			target: trailing != null && workspace.exists(path) && path.endsWith('.md') ? path : null,
			kind,
			icon: path,
			companion: findNode(tree, path)?.companion
		}
	];

	return (
		<nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-0.5">
			{crumbs.map((crumb, i) => {
				const isLast = i === crumbs.length - 1 && trailing == null;
				const { target } = crumb;
				return (
					<React.Fragment key={crumb.folder}>
						{i > 0 ? (
							<ChevronRight className="text-muted-foreground-3 size-(--icon-xs) shrink-0" />
						) : null}
						<Button
							variant="ghost"
							size="xs"
							disabled={target == null}
							aria-current={isLast ? 'page' : undefined}
							onClick={(e) => target != null && workspace.open(target, openTargetOf(e))}
							className={cn(
								'min-w-0 gap-1.5 text-sm disabled:opacity-100 data-disabled:opacity-100',
								isLast ? 'shrink-0 [--intent-text:var(--fg)]' : 'max-w-52'
							)}
						>
							<PageIcon
								path={crumb.icon}
								companion={crumb.companion}
								kind={crumb.kind}
								size="crumb"
							/>
							<span className="truncate">{crumb.title}</span>
						</Button>
					</React.Fragment>
				);
			})}
			{trailing != null ? (
				<>
					<ChevronRight className="text-muted-foreground-3 size-(--icon-xs) shrink-0" />
					<span aria-current="page" className="text-foreground truncate px-2 text-sm">
						{trailing}
					</span>
				</>
			) : null}
		</nav>
	);
};

/** The top bar's right side for a page or database: when it was edited and by whom, its star and its menu */
export const PageActions: React.FC<{ path: string; shell: ShellCx }> = (props) => {
	const { path, shell } = props;
	return (
		<div className="flex items-center gap-0.5">
			<LastEdited path={path} shell={shell} />
			<FavoriteButton path={path} />
			<PageMenu path={path} shell={shell} />
		</div>
	);
};

/**
 * "Edited 2 min ago by you", or by the agent that wrote it. Edits are on disk at once, so nothing is unsaved; an edit not in a version yet says so in the tooltip, and in the line once it has waited long.
 */
const LastEdited: React.FC<{ path: string; shell: ShellCx }> = (props) => {
	const { path, shell } = props;
	const workspace = useWorkspace();
	const { edit, isOutside } = useLastEdit(path);
	const now = useNow(30_000);
	useFeatureState(shell.$unversionedSince);
	if (edit == null) {
		return null;
	}
	// Agents first, then whoever saved the version: you, or someone whose versions came with a sync
	const person = edit.author == null || edit.author === workspace.info.user ? 'you' : edit.author;
	const by = isOutside
		? 'outside Kioku'
		: `by ${edit.agents.length > 0 ? [...new Set(edit.agents)].join(', ') : person}`;
	const at = new Date(edit.time * 1000);
	const edited = `Edited ${relativeTime(edit.time * 1000, now)} ${by}`;
	const notInVersion = edit.isUnsaved ? 'not in a version yet' : null;
	return (
		<Tooltip
			content={`${at.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}${
				notInVersion != null ? `, ${notInVersion}` : ''
			}`}
		>
			<button
				type="button"
				aria-label={notInVersion != null ? `${edited}, ${notInVersion}` : edited}
				onClick={() => {
					// The page's history, with the edit this line names open in the tab
					shell.showView('history');
					void openLatestEdit(workspace, path);
				}}
				className="text-muted-foreground-2 hover:text-foreground hover:bg-secondary focus-visible:outline-ring-inset mr-1 flex h-7 items-center gap-1 rounded px-2 text-xs whitespace-nowrap transition-colors duration-100 outline-none"
			>
				<span>{edited}</span>
				{notInVersion != null && shell.isVersionOverdue(now) ? (
					<span className="text-muted-foreground-3">· {notInVersion}</span>
				) : null}
			</button>
		</Tooltip>
	);
};

/** The page's last edit, read again whenever its changes do */
function useLastEdit(path: string): { edit: LastEdit | null; isOutside: boolean } {
	const workspace = useWorkspace();
	const changeKey = useCompute(
		workspace.versions.$changes,
		(changes) =>
			changes
				.filter((c) => c.path === path || c.path.startsWith(`${path}/`))
				.map((c) => `${c.path}:${c.id ?? ''}:${c.origin}`)
				.join('\n'),
		[path]
	);
	const diskRevision = useFeatureState(workspace.$diskRevision);
	const history = useFeatureState(workspace.versions.$history);
	const [result, setResult] = React.useState<{ path: string; edit: LastEdit | null } | null>(null);

	React.useEffect(() => {
		let isCurrent = true;
		workspace.lastEdit(path).then(
			(edit) => {
				if (isCurrent) {
					setResult({ path, edit });
				}
			},
			(error: unknown) => console.error(error)
		);
		return () => {
			isCurrent = false;
		};
	}, [workspace, path, changeKey, diskRevision, history]);

	return {
		edit: result?.path === path ? result.edit : null,
		isOutside: changeKey.includes(':outside')
	};
}

const FavoriteButton: React.FC<{ path: string }> = (props) => {
	const { path } = props;
	const workspace = useWorkspace();
	const isFavorite = useCompute(workspace.$favorites, (list) => list.includes(path), [path]);
	return (
		<IconButton
			label={isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}
			aria-pressed={isFavorite}
			onClick={() =>
				void tryOrTell("Couldn't change Favorites", () => workspace.setFavorite(path, !isFavorite))
			}
		>
			<Star className={cn(isFavorite && 'fill-(--warning) text-(--warning)')} />
		</IconButton>
	);
};

/** The page's or database's actions behind "…" */
const PageMenu: React.FC<{ path: string; shell: ShellCx }> = (props) => {
	const { path, shell } = props;
	const workspace = useWorkspace();
	const isPage = path.endsWith('.md');
	const absolute = `${workspace.root}/${path}`;
	return (
		<Menu>
			<MenuTrigger
				render={
					<IconButton label="Page actions">
						<Ellipsis />
					</IconButton>
				}
			/>
			<MenuContent align="end" className="w-52">
				<MenuItem onClick={() => copyText(absolute, 'path')}>
					<Link2 />
					Copy path
				</MenuItem>
				{isNative ? (
					<MenuItem onClick={() => void commands.revealInFinder(absolute)}>
						<FolderOpen />
						Reveal in Finder
					</MenuItem>
				) : null}
				<MenuItem onClick={() => workspace.open(path, 'new-tab')}>
					<PanelTopOpen />
					Open in new tab
				</MenuItem>
				<MenuSeparator />
				{isPage ? (
					<MenuItem
						onClick={() =>
							void tryOrTell("Couldn't duplicate the page", () => workspace.duplicate(path))
						}
					>
						<Copy />
						Duplicate
					</MenuItem>
				) : null}
				<MenuItem onClick={() => shell.$movingPath.set(path)}>
					<CornerUpRight />
					Move to…
				</MenuItem>
				<MenuSeparator />
				<MenuItem
					onClick={() => {
						shell.showView('history');
						void openLatestEdit(workspace, path);
					}}
				>
					<History />
					Version history
				</MenuItem>
				<MenuSeparator />
				<MenuItem
					intent="danger"
					onClick={() => void deleteWithUndo(workspace, nodeOf(workspace, path))}
				>
					<Trash2 />
					Delete
				</MenuItem>
			</MenuContent>
		</Menu>
	);
};
