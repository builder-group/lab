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
 *
 * The crumbs take the space the header's controls leave. When they don't fit, the parents after the first fold
 * into "…" from the top down, as in Notion, whose menu lists them; then the first goes too, and last the page's
 * own title truncates.
 */
export const Breadcrumb: React.FC<{ path: string; trailing?: string }> = (props) => {
	const { path, trailing } = props;
	const workspace = useWorkspace();
	const tree = useFeatureState(workspace.$tree);
	const ancestors = pageAncestors(path, tree, (p) => workspace.exists(p));
	const kind: TTreeKind =
		findNode(tree, path)?.kind ?? (path.endsWith('.md') ? 'page' : 'database');
	const crumbs: TCrumb[] = [
		...ancestors.map((a) => ({ ...a, icon: a.target ?? a.folder, companion: a.folder })),
		{
			folder: path,
			title: pageTitle(path),
			target: trailing != null && workspace.exists(path) && path.endsWith('.md') ? path : null,
			kind,
			icon: path,
			companion: findNode(tree, path)?.companion ?? undefined
		}
	];
	const parents = crumbs.length - 1;
	const navRef = React.useRef<HTMLElement>(null);
	const [space, setSpace] = React.useState(0);
	// How many parents are folded into "…", the ones after the first, then the first too, for this path and space
	const measured = `${crumbs.map((c) => c.title).join('\u0000')}\u0000${trailing ?? ''}\u0000${space}`;
	const [fold, setFold] = React.useState({ for: measured, count: 0 });
	if (fold.for !== measured) {
		setFold({ for: measured, count: 0 });
	}
	const folded = fold.for === measured ? fold.count : 0;

	// Folds one more parent while the crumbs overflow, before the frame paints
	React.useLayoutEffect(() => {
		const nav = navRef.current;
		if (nav != null && fold.count < parents && nav.scrollWidth > nav.clientWidth + 1) {
			setFold({ for: fold.for, count: fold.count + 1 });
		}
	}, [fold, parents]);
	React.useLayoutEffect(() => {
		const holder = navRef.current?.parentElement;
		if (holder == null) {
			return;
		}
		const observer = new ResizeObserver(() => setSpace(holder.clientWidth));
		observer.observe(holder);
		return () => observer.disconnect();
	}, []);

	const isAllFolded = folded >= parents;
	const hidden =
		folded === 0 ? [] : isAllFolded ? crumbs.slice(0, parents) : crumbs.slice(1, 1 + folded);
	const shown =
		folded === 0
			? crumbs
			: isAllFolded
				? crumbs.slice(parents)
				: [crumbs[0], ...crumbs.slice(1 + folded)];

	return (
		<nav
			ref={navRef}
			aria-label="Breadcrumb"
			className="flex min-w-0 items-center gap-0.5 overflow-hidden"
		>
			{shown.map((crumb, i) => {
				if (crumb == null) {
					return null;
				}
				const isPage = crumb === crumbs[parents];
				const isLast = isPage && trailing == null;
				const { target } = crumb;
				// The fold sits after the first crumb, or first when every parent is in it
				const fold =
					hidden.length > 0 && (isAllFolded ? i === 0 : i === 1) ? (
						<>
							{isAllFolded ? null : <Separator />}
							<FoldedCrumbs crumbs={hidden} />
							<Separator />
						</>
					) : i > 0 ? (
						<Separator />
					) : null;
				return (
					<React.Fragment key={crumb.folder}>
						{fold}
						<Button
							variant="ghost"
							size="xs"
							disabled={target == null}
							aria-current={isLast ? 'page' : undefined}
							onClick={(e) => target != null && workspace.open(target, openTargetOf(e))}
							className={cn(
								'gap-1.5 text-sm disabled:opacity-100 data-disabled:opacity-100',
								isLast && '[--intent-text:var(--fg)]',
								// Only once every parent is folded may the page's title give way
								isPage && isAllFolded ? 'min-w-0 shrink' : 'shrink-0',
								!isPage && 'max-w-52'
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
					<Separator />
					<span
						aria-current="page"
						className="text-foreground max-w-60 shrink-0 truncate px-2 text-sm"
					>
						{trailing}
					</span>
				</>
			) : null}
		</nav>
	);
};

interface TCrumb {
	folder: string;
	title: string;
	target: string | null;
	kind: TTreeKind;
	icon: string;
	companion?: string;
}

const Separator: React.FC = () => (
	<ChevronRight className="text-muted-foreground-3 size-(--icon-xs) shrink-0" />
);

/** Notion's "…" for the folded parents, its menu listing them from the top down */
const FoldedCrumbs: React.FC<{ crumbs: TCrumb[] }> = (props) => {
	const { crumbs } = props;
	const workspace = useWorkspace();
	return (
		<Menu>
			<MenuTrigger
				render={
					<Button variant="ghost" size="xs" aria-label="Show hidden parents" className="shrink-0">
						…
					</Button>
				}
			/>
			<MenuContent className="max-w-72 min-w-48">
				{crumbs.map((crumb) => (
					<MenuItem
						key={crumb.folder}
						disabled={crumb.target == null}
						onClick={(e) => crumb.target != null && workspace.open(crumb.target, openTargetOf(e))}
					>
						<PageIcon
							path={crumb.icon}
							companion={crumb.companion}
							kind={crumb.kind}
							size="crumb"
						/>
						<span className="truncate">{crumb.title}</span>
					</MenuItem>
				))}
			</MenuContent>
		</Menu>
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
	useFeatureState(workspace.versions.$unversionedSince);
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
					shell.showPageHistory();
					void openLatestEdit(workspace, path);
				}}
				// Hidden in a narrow panel, such as beside a peek, so the crumbs keep their room
				className="text-muted-foreground-2 hover:text-foreground hover:bg-secondary focus-visible:outline-ring-inset mr-1 flex h-7 items-center gap-1 rounded px-2 text-xs whitespace-nowrap transition-colors duration-100 outline-none @max-2xl:hidden"
			>
				<span>{edited}</span>
				{notInVersion != null && workspace.versions.isOverdue(now) ? (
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
					<MenuItem onClick={() => void commands.revealInFinder(workspace.root, path)}>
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
						shell.showPageHistory();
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
