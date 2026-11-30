import { useCompute, useFeatureState } from 'feature-react/state';
import {
	ChevronRight,
	Copy,
	CornerUpRight,
	Ellipsis,
	FileCode,
	FileText,
	FolderOpen,
	History,
	Link,
	Link2,
	Lock,
	MoveHorizontal,
	PanelRight,
	PanelTopOpen,
	Search,
	Star,
	Trash2
} from 'lucide-react';
import React from 'react';
import {
	Button,
	copyText,
	IconButton,
	Menu,
	MenuContent,
	MenuItem,
	MenuSeparator,
	MenuShortcut,
	MenuSwitchItem,
	MenuTrigger,
	Tooltip,
	tryOrTell
} from '@/components';
import { commands, isNative } from '@/environment';
import { cn, relativeTime, useNow } from '@/lib';
import { $isMarkdownMode, $openPages, editAuthor, toggleMarkdownMode, useLastEdit } from '../page';
import {
	findNode,
	openTargetOf,
	pageAncestors,
	PageIcon,
	pageTitle,
	useWorkspace,
	type TTreeKind
} from '../workspace';
import { deleteWithUndo, nodeOf } from './page-actions';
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

/**
 * The top bar's right side for a page or database: when it was edited and by whom, its star, a page's panel and its
 * menu
 */
export const PageActions: React.FC<{
	path: string;
	shell: ShellCx;
	hasPanel: boolean;
	isPanelShown: boolean;
}> = (props) => {
	const { path, shell, hasPanel, isPanelShown } = props;
	return (
		<div className="flex items-center gap-0.5">
			<LastEdited path={path} shell={shell} />
			<FavoriteButton path={path} />
			{hasPanel ? (
				<IconButton
					label="Page info"
					shortcut="⇧⌘I"
					data-page-panel-toggle
					data-selected={isPanelShown ? '' : undefined}
					aria-pressed={isPanelShown}
					onClick={() => shell.togglePagePanel()}
				>
					<PanelRight />
				</IconButton>
			) : null}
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
	const by = isOutside ? 'outside Kioku' : `by ${editAuthor(edit, workspace.info.user)}`;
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
				// The page's history, with the edit this line names open in the tab
				onClick={() => shell.openPageHistory(path)}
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

/**
 * The page's or database's actions behind "…", like Notion's: Copy link, Duplicate, Move to and Version history, then
 * a page's Full width and Lock page, Find in page and Markdown mode, and "Last edited" at its foot. A page's Copy path
 * and Reveal in Finder are in its panel's Info, so only a database, which has no panel, lists them here.
 */
const PageMenu: React.FC<{ path: string; shell: ShellCx }> = (props) => {
	const { path, shell } = props;
	const workspace = useWorkspace();
	const isPage = path.endsWith('.md');
	const isMarkdownMode = useFeatureState($isMarkdownMode);
	// The open page's settings, which it reads from its file; absent for a database
	const page = useCompute($openPages, (pages) => (isPage ? (pages[path] ?? null) : null), [
		path,
		isPage
	]);
	const isLocked = page?.isLocked ?? false;
	return (
		<Menu>
			<MenuTrigger
				render={
					<IconButton label="Page actions">
						<Ellipsis />
					</IconButton>
				}
			/>
			<MenuContent align="end" className="w-60">
				{isPage ? (
					<MenuItem onClick={() => copyText(fileUrl(`${workspace.root}/${path}`), 'link')}>
						<Link />
						Copy link
					</MenuItem>
				) : (
					<MenuItem onClick={() => copyText(`${workspace.root}/${path}`, 'path')}>
						<Link2 />
						Copy path
					</MenuItem>
				)}
				{isNative && !isPage ? (
					<MenuItem onClick={() => void commands.revealInFinder(workspace.root, path)}>
						<FolderOpen />
						Reveal in Finder
					</MenuItem>
				) : null}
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
				<MenuItem onClick={() => shell.openPageHistory(path)}>
					<History />
					Version history
				</MenuItem>
				<MenuItem onClick={() => workspace.open(path, 'new-tab')}>
					<PanelTopOpen />
					Open in new tab
				</MenuItem>
				{page != null ? (
					<>
						<MenuSeparator />
						<MenuSwitchItem
							checked={page.isFullWidth}
							disabled={isLocked}
							onCheckedChange={(checked) => page.setFullWidth(checked)}
						>
							<MoveHorizontal />
							Full width
						</MenuSwitchItem>
						<MenuSwitchItem
							checked={isLocked}
							onCheckedChange={(checked) => page.setLocked(checked)}
						>
							<Lock />
							Lock page
						</MenuSwitchItem>
					</>
				) : null}
				{isPage ? (
					<>
						<MenuSeparator />
						{page != null && !isMarkdownMode ? (
							<MenuItem onClick={() => page.find()}>
								<Search />
								Find in page
								<MenuShortcut>⌘F</MenuShortcut>
							</MenuItem>
						) : null}
						<MenuItem onClick={() => toggleMarkdownMode()}>
							{isMarkdownMode ? <FileText /> : <FileCode />}
							{isMarkdownMode ? 'Edit as page' : 'Edit as Markdown'}
							<MenuShortcut>⇧⌘\</MenuShortcut>
						</MenuItem>
					</>
				) : null}
				<MenuSeparator />
				<MenuItem
					intent="danger"
					disabled={isLocked}
					onClick={() => void deleteWithUndo(workspace, nodeOf(workspace, path))}
				>
					<Trash2 />
					Delete
				</MenuItem>
				<LastEditedFooter path={path} />
			</MenuContent>
		</Menu>
	);
};

/** Notion's foot of the page menu: who edited the page last, and when in full */
const LastEditedFooter: React.FC<{ path: string }> = (props) => {
	const { path } = props;
	const workspace = useWorkspace();
	const { edit, isOutside } = useLastEdit(path);
	if (edit == null) {
		return null;
	}
	const by = isOutside ? 'Outside Kioku' : capitalize(editAuthor(edit, workspace.info.user));
	const at = new Date(edit.time * 1000).toLocaleString('en-GB', {
		dateStyle: 'medium',
		timeStyle: 'short'
	});
	return (
		<>
			<MenuSeparator />
			<div
				role="note"
				aria-label="Last edited"
				className="text-muted-foreground-2 flex flex-col gap-0.5 px-2 pt-1 pb-1.5 text-xs"
			>
				<span aria-hidden className="text-muted-foreground-3">
					Last edited
				</span>
				<span>
					{by} · {at}
				</span>
			</div>
		</>
	);
};

/**
 * Notion's "Locked" after the crumbs of a locked page, which unlocks it on a click, as Lock page in the page's menu
 * does
 */
export const LockedBadge: React.FC<{ path: string }> = (props) => {
	const { path } = props;
	const page = useCompute($openPages, (pages) => pages[path] ?? null, [path]);
	if (page?.isLocked !== true) {
		return null;
	}
	return (
		<Tooltip content="Unlock page">
			<Button
				variant="ghost"
				size="xs"
				onClick={() => page.setLocked(false)}
				className="text-muted-foreground-2 shrink-0 gap-1 text-sm"
			>
				<Lock className="size-(--icon-xs)" />
				Locked
			</Button>
		</Tooltip>
	);
};

function capitalize(text: string): string {
	return text.charAt(0).toUpperCase() + text.slice(1);
}

/** A file's `file://` URL, each part of its path escaped, as Finder and other apps take it */
function fileUrl(path: string): string {
	return `file://${path
		.split('/')
		.map((part) => encodeURIComponent(part))
		.join('/')}`;
}
