import { useCompute, useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	Button,
	IconButton,
	Input,
	LockIcon,
	Menu,
	MenuContent,
	MenuItem,
	MenuTrigger,
	Popover,
	PopoverContent,
	PopoverTrigger,
	StarIcon,
	ToolbarCapsule,
	Tooltip,
	tryOrTell
} from '@/components';
import { useNow } from '@/hooks';
import { cn, fullTime, relativeTime } from '@/lib';
import { PLACE_ICONS } from '@/ui';
import { editAuthor, useLastEdit } from '../page';
import {
	openTargetOf,
	pageAncestors,
	PageIcon,
	pageName,
	useIsReadOnly,
	useShownTitle,
	useTabPage,
	useWorkspace
} from '../workspace';
import { PageMenu } from './page-menu/PageMenu';
import { usePanePanel } from './PagePane';
import { RenameField } from './RenameField';
import type { ShellCx } from './ShellCx';

/**
 * Where the open page is, like Notion's top bar: its parents, each with its icon and opening it on a click, then
 * the page itself, which a click renames. Plain folders, such as Journal, show but open nothing.
 *
 * The crumbs take the space the header's controls leave. When they don't fit, the parents after the first fold
 * into "…" from the top down, as in Notion, whose menu lists them; then the first goes too, and last the page's
 * own title truncates.
 */
export const Breadcrumb: React.FC<{ path: string }> = (props) => {
	const { path } = props;
	const workspace = useWorkspace();
	// Drawn again as the pages above it change
	useFeatureState(workspace.tree.$tree);
	const title = useShownTitle(path, workspace.tree.pageTitle(path));
	const ancestors = pageAncestors(path, workspace.tree);
	const crumbs: TCrumb[] = [
		...ancestors.map((a) => ({ ...a, icon: a.target ?? a.folder })),
		{
			folder: path,
			title,
			target: null,
			icon: path
		}
	];
	const parents = crumbs.length - 1;
	const navRef = React.useRef<HTMLElement>(null);
	const [space, setSpace] = React.useState(0);
	// How many parents are folded into "…", the ones after the first, then the first too, for this path and space
	const measured = `${crumbs.map((c) => c.title).join('\u0000')}\u0000${space}`;
	const [fold, setFold] = React.useState({ for: measured, count: 0 });
	// Measuring again starts without the "…", which would take its open menu with it, such as while the window narrows
	const [foldOpenOn, setFoldOpenOn] = React.useState<string | null>(null);
	const isFoldOpen = foldOpenOn === path;
	const isMeasured = fold.for === measured || isFoldOpen;
	if (!isMeasured) {
		setFold({ for: measured, count: 0 });
	}
	const folded = isMeasured ? fold.count : 0;

	// Folds one more parent while the crumbs overflow, before the frame paints
	React.useLayoutEffect(() => {
		const nav = navRef.current;
		if (
			nav != null &&
			!isFoldOpen &&
			fold.count < parents &&
			nav.scrollWidth > nav.clientWidth + 1
		) {
			setFold({ for: fold.for, count: fold.count + 1 });
		}
	}, [fold, parents, isFoldOpen]);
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
		<nav ref={navRef} aria-label="Breadcrumb" className="flex min-w-0 items-center overflow-hidden">
			{shown.map((crumb, i) => {
				if (crumb == null) {
					return null;
				}
				const isPage = crumb === crumbs[parents];
				const { target } = crumb;
				// The fold sits after the first crumb, or first when every parent is in it
				const fold =
					hidden.length > 0 && (isAllFolded ? i === 0 : i === 1) ? (
						<>
							{isAllFolded ? null : <Separator />}
							<FoldedCrumbs
								crumbs={hidden}
								isOpen={isFoldOpen}
								onOpenChange={(isOpen) => setFoldOpenOn(isOpen ? path : null)}
							/>
							<Separator />
						</>
					) : i > 0 ? (
						<Separator />
					) : null;
				return (
					<React.Fragment key={crumb.folder}>
						{fold}
						{isPage ? (
							// Only once every parent is folded may the page's title give way
							<PageCrumb crumb={crumb} className={isAllFolded ? 'min-w-0 shrink' : 'shrink-0'} />
						) : (
							<Button
								variant="ghost"
								isDisabled={target == null}
								onClick={(e) => target != null && workspace.tabs.open(target, openTargetOf(e))}
								className={cn(CRUMB, PLACE_CRUMB, 'max-w-52 shrink-0')}
							>
								<CrumbLabel crumb={crumb} />
							</Button>
						)}
					</React.Fragment>
				);
			})}
		</nav>
	);
};

interface TCrumb {
	folder: string;
	title: string;
	target: string | null;
	icon: string;
}

/*
 * A crumb, Notion's: a bar's ghost button, its height, text and hover the place's, its plate as close around its
 * content as a top bar's ⌄ button's, so the titles sit a "/" apart
 */
const CRUMB = 'px-(--menu-button-px) text-sm';

// A crumb that does nothing on a click keeps its text: it is a place, not an unavailable action
const PLACE_CRUMB =
	'disabled:text-[var(--intent-text,var(--muted))] data-disabled:text-[var(--intent-text,var(--muted))]';

const CrumbLabel: React.FC<{ crumb: TCrumb }> = (props) => {
	const { crumb } = props;
	return (
		<>
			<PageIcon path={crumb.icon} />
			<span className="truncate">{crumb.title}</span>
		</>
	);
};

/**
 * The open page's own crumb, which as Notion's renames the page on a click, in a field under it. A folder and a
 * locked page show theirs alone.
 */
const PageCrumb: React.FC<{ crumb: TCrumb; className: string }> = (props) => {
	const { crumb, className } = props;
	const { folder: path } = crumb;
	const workspace = useWorkspace();
	const crumbRef = React.useRef<HTMLButtonElement>(null);
	const [isOpen, setIsOpen] = React.useState(false);
	const isLocked = useFeatureState(useTabPage(path)?.$settings)?.isLocked === true;
	const title = useShownTitle(path, workspace.tree.pageTitle(path));
	const kind = workspace.tree.entry(path)?.kind;
	const rename = (to: string): void => {
		const next = to.trim();
		if (next !== '' && next !== title) {
			void tryOrTell("Couldn't rename the page", () => workspace.pages.rename(path, next));
		}
	};
	return (
		// The crumb as the opener, so a press on it doesn't leave the field, which would close it for the press to open
		<Popover open={isOpen} opener={crumbRef} onOpenChange={setIsOpen}>
			<PopoverTrigger
				ref={crumbRef}
				isDisabled={kind === 'folder' || isLocked}
				render={
					<Button
						variant="ghost"
						aria-current="page"
						className={cn(CRUMB, PLACE_CRUMB, '[--intent-text:var(--base-content)]', className)}
					>
						<CrumbLabel crumb={crumb} />
					</Button>
				}
			/>
			<PopoverContent align="start" aria-label="Rename" className="w-(--w-menu-lg) p-2">
				{kind === 'database' ? (
					// A database's title is text
					<Input
						autoFocus
						defaultValue={title}
						placeholder={pageName('')}
						aria-label="Name"
						onFocus={(e) => e.currentTarget.select()}
						onBlur={(e) => rename(e.currentTarget.value)}
						onKeyDown={(e) => {
							// Escape keeps the name as typed too, as in every field edited in place
							if (e.key === 'Enter' || e.key === 'Escape') {
								e.currentTarget.blur();
								setIsOpen(false);
							}
						}}
					/>
				) : (
					<RenameField
						path={path}
						onDone={() => setIsOpen(false)}
						// As the library's field
						className="bg-base-100 border-separator focus-within:outline-field h-(--field-h) rounded border px-2 leading-(--field-h)"
					/>
				)}
			</PopoverContent>
		</Popover>
	);
};

/**
 * Notion's "/" between the crumbs, in the text's size, with a hair's room either side, so a crumb's plate under the
 * pointer stands clear of it. It divides,
 * so it takes a separator's tone, a step under the faint text of an icon or a placeholder, as Notion's slash is
 * nearly a hairline's gray beside its crumbs' text.
 */
const Separator: React.FC = () => (
	<span aria-hidden className="text-separator-strong mx-0.5 shrink-0 text-sm select-none">
		/
	</span>
);

/** Notion's "…" for the folded parents, its menu listing them from the top down */
const FoldedCrumbs: React.FC<{
	crumbs: TCrumb[];
	isOpen: boolean;
	onOpenChange: (isOpen: boolean) => void;
}> = (props) => {
	const { crumbs, isOpen, onOpenChange } = props;
	const workspace = useWorkspace();
	return (
		<Menu open={isOpen} opener="trigger" onOpenChange={onOpenChange}>
			<MenuTrigger
				render={
					<Button
						variant="ghost"
						aria-label="Show hidden parents"
						className={cn(CRUMB, 'shrink-0')}
					>
						…
					</Button>
				}
			/>
			<MenuContent className="max-w-(--w-menu-lg) min-w-(--w-menu-sm)">
				{crumbs.map((crumb) => (
					<MenuItem
						key={crumb.folder}
						isDisabled={crumb.target == null}
						onClick={(e) =>
							crumb.target != null && workspace.tabs.open(crumb.target, openTargetOf(e))
						}
					>
						<PageIcon path={crumb.icon} />
						<span className="truncate">{crumb.title}</span>
					</MenuItem>
				))}
			</MenuContent>
		</Menu>
	);
};

/**
 * The top bar's right side for a page or database, the tab's or the peek's: when it was edited and by whom, then on one
 * capsule its star, the page panel's toggle where its pane offers the panel, and its menu, each acting on `path`. The
 * toggle opens and closes its own pane's page panel, and shows as pressed while that one shows.
 */
export const PageActions: React.FC<{
	path: string;
	shell: ShellCx;
	/** In the peek's bar, whose page's menu leaves out what only the tab's page has */
	isPeek?: boolean;
}> = (props) => {
	const { path, shell, isPeek = false } = props;
	const panel = usePanePanel();
	const isReadOnly = useIsReadOnly();
	return (
		<div className="flex items-center">
			<LastEdited path={path} shell={shell} />
			<ToolbarCapsule aria-label="Page">
				{isReadOnly ? null : <FavoriteButton path={path} />}
				{panel.isOffered ? (
					<IconButton
						label="Page info"
						shortcut="⇧⌘I"
						isCurrent={panel.isShown}
						aria-pressed={panel.isShown}
						onClick={() => shell.togglePagePanel(panel.pane)}
					>
						<PLACE_ICONS.page_panel />
					</IconButton>
				) : null}
				<PageMenu path={path} shell={shell} isPeek={isPeek} />
			</ToolbarCapsule>
		</div>
	);
};

/**
 * "Edited 2 min ago by you", or by the agent that wrote it. Edits are on disk at once, so nothing is unsaved; an edit
 * not in a version yet says so in the tooltip, and in the line once it has waited long.
 */
const LastEdited: React.FC<{ path: string; shell: ShellCx }> = (props) => {
	const { path, shell } = props;
	const workspace = useWorkspace();
	const edit = useLastEdit(path);
	const now = useNow(30_000);
	useFeatureState(workspace.versions.$unversionedSince);
	if (edit == null) {
		return null;
	}
	// Agents and outside Kioku first, then whoever saved the version: you, or someone whose versions came with a sync
	const isOutsideOnly = edit.outside && edit.agents.length === 0;
	const by = isOutsideOnly ? 'outside Kioku' : `by ${editAuthor(edit, workspace.info.user)}`;
	const edited = `Edited ${relativeTime(edit.time * 1000, now)} ${by}`;
	const notInVersion = edit.isUnsaved ? 'not in a version yet' : null;
	return (
		<Tooltip
			content={`${fullTime(edit.time * 1000)}${notInVersion != null ? `, ${notInVersion}` : ''}`}
		>
			<Button
				variant="ghost"
				size="auto"
				aria-label={notInVersion != null ? `${edited}, ${notInVersion}` : edited}
				// The page's history, with the edit this line names open in the tab
				onClick={() => shell.openPageHistory(path)}
				// Hidden in a narrow panel, such as beside a peek, so the crumbs keep their room
				className="text-subtle focus-visible:outline-ring-inset mr-2 flex h-(--control-h) gap-1 px-2 text-xs @max-2xl:hidden"
			>
				<span>{edited}</span>
				{notInVersion != null && workspace.versions.isOverdue(now) ? (
					<span className="text-faint">· {notInVersion}</span>
				) : null}
			</Button>
		</Tooltip>
	);
};

const FavoriteButton: React.FC<{ path: string }> = (props) => {
	const { path } = props;
	const workspace = useWorkspace();
	const isFavorite = useCompute(workspace.tree.$favorites, (list) => list.includes(path), [path]);
	return (
		<IconButton
			label={isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}
			aria-pressed={isFavorite}
			onClick={() =>
				void tryOrTell("Couldn't change Favorites", () =>
					workspace.settings.setFavorite(path, !isFavorite)
				)
			}
		>
			<StarIcon className={cn(isFavorite && 'fill-(--warning) text-(--warning)')} />
		</IconButton>
	);
};

/**
 * Notion's "Locked" after the crumbs of a locked page, which unlocks it on a click, as Lock page in the page's menu
 * does
 */
export const LockedBadge: React.FC<{ path: string }> = (props) => {
	const { path } = props;
	const page = useTabPage(path);
	const isReadOnly = useIsReadOnly();
	const isLocked = useFeatureState(page?.$settings)?.isLocked === true;
	if (page == null || !isLocked || isReadOnly) {
		return null;
	}
	return (
		<Tooltip content="Unlock page">
			<Button
				variant="ghost"
				onClick={() => page.setLocked(false)}
				className="text-subtle shrink-0 text-sm"
			>
				<LockIcon className="size-icon-sm" />
				Locked
			</Button>
		</Tooltip>
	);
};
