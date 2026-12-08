import React from 'react';
import {
	Avatar,
	Button,
	Card,
	CompassIcon,
	ContextMenu,
	ContextMenuContent,
	ContextMenuTrigger,
	EllipsisIcon,
	FileInputIcon,
	FileTextIcon,
	FolderOpenIcon,
	FolderXIcon,
	IconButton,
	Menu,
	MenuContent,
	MenuItem,
	MenuSeparator,
	MenuTrigger,
	PAGE_TITLE,
	PlusIcon,
	Table2Icon,
	Tile,
	tryOrTell,
	type TIcon
} from '@/components';
import { appConfig, commands, type Icon, type PageCard } from '@/environment';
import { cn, relativeTime, VERSION } from '@/lib';
import { recentPages } from '../../workspace';
import { homeRecents, previewPage, splitPath, type TGlimpseState } from './home-view';
import { useGlimpses } from './use-glimpses';

/**
 * Home, the place above workspaces, composed as a Mac app's welcome window is, Xcode's, and centered in the window at
 * a readable width: on one side Kioku's mark and the ways to start a workspace, each a row with its icon, name and a
 * quiet line on what it does; on the other what Home is mostly for, the pages visited last across workspaces, then
 * the workspaces this device remembers, each card with a page of it in small. On a first start, with no workspace
 * yet, the mark and the rows are the whole window, the tour first. Its top is clean, no title bar. Everything shows
 * from the workspaces' files and this device's records, so it is as fresh as the folders, and nothing of it is
 * written to a workspace. See docs/decisions/home.md.
 */
export const Home: React.FC<THomeProps> = (props) => {
	const { home, here } = props;
	const glimpses = useGlimpses(home.workspaces, here?.flush);
	const recents = homeRecents(recentPages(), home.workspaces, glimpses, RECENT_LIMIT);
	const isFirstStart = !home.workspaces.length;

	const open = (path: string): void => {
		if (here?.path === path) {
			here.onReturn();
		} else {
			home.onOpen(path);
		}
	};
	const openPage = (workspace: string, page: string): void => {
		if (here?.path === workspace) {
			here.onOpenPage(page);
		} else {
			home.onOpenPage(workspace, page);
		}
	};
	// The open workspace leads, the way back to its tabs
	const listed =
		here == null || !home.workspaces.includes(here.path)
			? home.workspaces
			: [here.path, ...home.workspaces.filter((path) => path !== here.path)];

	return (
		<Card variant="panel" className="min-w-0 flex-1">
			{/* Centered both ways while it fits, from the top once it scrolls, as auto margins do */}
			<div className="@container flex min-h-0 flex-1 flex-col overflow-y-auto">
				{isFirstStart ? (
					<div className="m-auto flex w-full max-w-(--w-welcome) flex-col px-8 py-16">
						<Welcome home={home} isFirstStart />
					</div>
				) : (
					<div className="m-auto flex w-full max-w-(--w-home) flex-col gap-x-14 gap-y-10 px-12 py-14 @3xl:flex-row">
						<aside aria-label="Start" className="flex shrink-0 flex-col @3xl:w-(--w-home-aside)">
							<Welcome home={home} isFirstStart={false} />
						</aside>
						<div className="flex min-w-0 flex-1 flex-col gap-10">
							{recents.length > 0 ? (
								<HomeSection
									label="Recently visited"
									grid="grid-cols-[repeat(auto-fill,minmax(var(--w-card-sm),1fr))]"
								>
									{recents.map(({ workspace, card }) => (
										<PageTile
											key={`${workspace}\n${card.path}`}
											card={card}
											workspace={glimpseName(glimpses[workspace], workspace)}
											onOpen={() => openPage(workspace, card.path)}
										/>
									))}
								</HomeSection>
							) : null}
							<HomeSection
								label="Workspaces"
								grid="grid-cols-[repeat(auto-fill,minmax(var(--w-card),1fr))]"
							>
								{listed.map((path) => (
									<WorkspaceTile
										key={path}
										path={path}
										state={glimpses[path] ?? LOADING}
										isHere={here?.path === path}
										onOpen={() => open(path)}
										onRemove={() => home.onRemove(path)}
									/>
								))}
							</HomeSection>
						</div>
					</div>
				)}
			</div>
		</Card>
	);
};

interface THomeProps {
	home: THomeActions;
	/** The workspace open in the window, `null` while none is */
	here: THomeHere | null;
}

/** What Home starts, opens and forgets, from the app's flows */
export interface THomeActions {
	/** The workspaces this device remembers, newest first, the open one too */
	workspaces: string[];
	onOpen: (path: string) => void;
	/** Opens the workspace at `workspace` on its page `page` */
	onOpenPage: (workspace: string, page: string) => void;
	onNewWorkspace: () => void;
	onOpenFolder: () => void;
	onImport: () => void;
	/** Opens the tour of Kioku, a sample workspace in a folder of the app's own, made the first time */
	onTour: () => void;
	/** Forgets a workspace on this device; its files stay as they are */
	onRemove: (path: string) => void;
}

/** The workspace open in the window, which Home goes back to rather than opens again */
export interface THomeHere {
	path: string;
	/** Writes the open pages' typing, so the workspace reads as it shows */
	flush: () => Promise<void>;
	onReturn: () => void;
	onOpenPage: (page: string) => void;
}

/** A section of Home, its label over a grid of cards */
const HomeSection: React.FC<{ label: string; grid: string; children: React.ReactNode }> = (
	props
) => {
	const { label, grid, children } = props;
	return (
		<section aria-label={label}>
			<h2 className="text-subtle flex h-(--h-row) items-center text-xs font-semibold">{label}</h2>
			<div className={cn('mt-1 grid gap-3', grid)}>{children}</div>
		</section>
	);
};

/**
 * Kioku's mark and the ways to start a workspace, each in one place and each a row of a welcome window, its icon on a
 * plate, its name and a line on what it does: New workspace…, Open folder…, Import from Notion… and the tour, a sample
 * workspace to read and try things in. On a first start it welcomes, says what Kioku is and leads with the tour;
 * beside the workspaces it names the app and its version and lists the tour last.
 */
const Welcome: React.FC<{ home: THomeActions; isFirstStart: boolean }> = (props) => {
	const { home, isFirstStart } = props;
	const tour = (
		<StartRow
			icon={CompassIcon}
			title="Take the tour"
			detail="Try Kioku in a sample workspace"
			onClick={home.onTour}
		/>
	);
	return (
		<>
			<header className={cn('flex flex-col gap-1', isFirstStart && 'items-center text-center')}>
				<img
					src={appConfig.icon}
					alt=""
					draggable={false}
					className="mb-3 size-[round(calc(64px*var(--ui-scale)),1px)] select-none"
				/>
				{isFirstStart ? (
					<>
						<h1 className="text-base-content text-2xl font-bold">Welcome to {appConfig.name}</h1>
						<p className="text-muted text-sm text-balance">
							Notes in plain Markdown files on your Mac, with every version kept and every edit by
							an agent there to review.
						</p>
					</>
				) : (
					<>
						<h1 className="text-base-content text-xl font-bold">{appConfig.name}</h1>
						<p className="text-subtle text-xs">Version {VERSION}</p>
					</>
				)}
			</header>
			<div
				role="group"
				aria-label="Start a workspace"
				// The rows' icons line up with the mark above them
				className={cn('-mx-2.5 flex flex-col gap-0.5', isFirstStart ? 'mt-8' : 'mt-6')}
			>
				{isFirstStart ? tour : null}
				<StartRow
					icon={PlusIcon}
					title="New workspace…"
					detail="Start in an empty folder"
					onClick={home.onNewWorkspace}
				/>
				<StartRow
					icon={FolderOpenIcon}
					title="Open folder…"
					detail="Use a folder of Markdown files"
					onClick={home.onOpenFolder}
				/>
				<StartRow
					icon={FileInputIcon}
					title="Import from Notion…"
					detail="Bring your pages and databases over"
					onClick={home.onImport}
				/>
				{isFirstStart ? null : tour}
			</div>
		</>
	);
};

/**
 * A way to start, a row of a welcome window as Xcode's: its icon on a plate, its name in the text's color and a quiet
 * line under it, the whole row a ghost button, so it reads as something to do rather than as a hint beside the cards.
 * Named by its name alone, its line said only to the eye.
 */
const StartRow: React.FC<{ icon: TIcon; title: string; detail: string; onClick: () => void }> = (
	props
) => {
	const { icon: Icon, title, detail, onClick } = props;
	return (
		<Button
			variant="ghost"
			size="auto"
			aria-label={title}
			onClick={onClick}
			className="w-full justify-start gap-3 rounded-(--radius-card) px-2.5 py-2 text-left [--intent-text:var(--base-content)]"
		>
			<span
				aria-hidden
				className="bg-fill-subtle text-muted flex size-8 shrink-0 items-center justify-center rounded-(--radius-button)"
			>
				<Icon className="size-(--icon-base)" />
			</span>
			<span aria-hidden className="flex min-w-0 flex-col gap-px">
				<span className="text-base-content truncate text-sm font-medium">{title}</span>
				<span className="text-subtle truncate text-xs">{detail}</span>
			</span>
		</Button>
	);
};

/**
 * A workspace's card: one of its pages in small, its name, folder and last edit. A click opens it, or goes back to
 * it while it is open; ⋯ and right-click give Reveal in Finder and Remove from list, which forgets it here only.
 */
const WorkspaceTile: React.FC<TWorkspaceTileProps> = (props) => {
	const { path, state, isHere, onOpen, onRemove } = props;
	const name = glimpseName(state, path);
	const edited = state.status === 'ready' ? state.glimpse.edited : null;
	const items = (
		<>
			<MenuItem onClick={onOpen}>Open</MenuItem>
			<MenuItem
				onClick={() =>
					void tryOrTell("Couldn't show the folder in Finder", () => commands.revealWorkspace(path))
				}
			>
				Reveal in Finder
			</MenuItem>
			<MenuSeparator />
			{/* The open workspace would be remembered again at once */}
			<MenuItem disabled={isHere} onClick={onRemove}>
				Remove from list
			</MenuItem>
		</>
	);
	return (
		<ContextMenu>
			{/* Rounded as the card, so the ring that marks it while its menu is open follows its corners */}
			<ContextMenuTrigger render={<div className="min-w-0 rounded-(--radius-card)" />}>
				<Tile
					aria-label={name}
					aria-current={isHere ? 'page' : undefined}
					preview={<WorkspacePreview state={state} name={name} />}
					leading={<Avatar name={name} size="xs" />}
					title={name}
					// The open one says so in words, as its last line, rather than with a mark that reads as a button
					meta={[
						<FolderPath key="path" path={path} />,
						[
							isHere ? 'Open in this window' : '',
							state.status === 'gone'
								? 'Folder not found'
								: edited != null
									? `Edited ${relativeTime(edited)}`
									: ''
						]
							.filter(Boolean)
							.join(' · ')
					].filter(Boolean)}
					onClick={onOpen}
					actions={
						<Menu>
							<MenuTrigger
								render={<IconButton label="Workspace actions" size="regular" variant="solid" />}
							>
								<EllipsisIcon />
							</MenuTrigger>
							<MenuContent align="end" className="w-(--w-menu-sm)">
								{items}
							</MenuContent>
						</Menu>
					}
				/>
			</ContextMenuTrigger>
			<ContextMenuContent className="w-(--w-menu-sm)">{items}</ContextMenuContent>
		</ContextMenu>
	);
};

/**
 * A workspace's folder in a card's line, cut to the card's width in its middle as Finder cuts a path: the folders it
 * sits in give way first, its own name shows whole while it fits; the whole path on hover
 */
const FolderPath: React.FC<{ path: string }> = (props) => {
	const { path } = props;
	const { folders, name } = splitPath(path);
	return (
		<span title={path} className="flex min-w-0">
			<span className="min-w-0 truncate">{folders}</span>
			<span className="max-w-full shrink-0 truncate">{name}</span>
		</span>
	);
};

interface TWorkspaceTileProps {
	path: string;
	state: TGlimpseState;
	isHere: boolean;
	onOpen: () => void;
	onRemove: () => void;
}

/**
 * A workspace in small: the page visited last there, else the one edited last, as a page of paper on the window's
 * background, its icon, title and first lines at half their size; the workspace's mark without a page
 */
const WorkspacePreview: React.FC<{ state: TGlimpseState; name: string }> = (props) => {
	const { state, name } = props;
	if (state.status === 'loading') {
		return null;
	}
	if (state.status === 'gone') {
		return (
			<span className="text-faint flex flex-1 items-center justify-center">
				<FolderXIcon className="size-(--icon-xl)" />
			</span>
		);
	}
	const page = previewPage(state.glimpse);
	if (page == null) {
		return (
			<span className="flex flex-1 items-center justify-center">
				<Avatar name={name} size="lg" />
			</span>
		);
	}
	return <PagePaper card={page} />;
};

/**
 * A page in small, as a page of paper on the window's background: its icon, title and first lines at half their
 * size, so a card shows what the page holds rather than an empty band. A database shows its glyph and title.
 */
const PagePaper: React.FC<{ card: PageCard }> = (props) => {
	const { card } = props;
	return (
		<span className="bg-base-200 shadow-card absolute inset-x-4 top-4 bottom-0 overflow-hidden rounded-t-(--radius-card)">
			<span className="flex w-[200%] origin-top-left scale-50 flex-col items-start px-12 pt-10">
				{card.icon != null || card.isDatabase ? (
					<CardIcon card={card} className="mb-2 size-(--icon-header)" />
				) : null}
				<span className={cn(PAGE_TITLE, 'line-clamp-2')}>{card.title || 'Untitled'}</span>
				<span className="text-base-content/80 mt-3 line-clamp-6 w-full text-(length:--content-body) leading-(--content-line) whitespace-pre-line">
					{card.lines.join('\n')}
				</span>
			</span>
		</span>
	);
};

/** A page's card in Recently visited: the page in small, its title, where it is and when it was edited */
const PageTile: React.FC<{ card: PageCard; workspace: string; onOpen: () => void }> = (props) => {
	const { card, workspace, onOpen } = props;
	const title = card.title || 'Untitled';
	return (
		<Tile
			aria-label={title}
			preview={<PagePaper card={card} />}
			title={title}
			meta={[
				[workspace, ...card.crumbs].join(' / '),
				card.edited != null ? `Edited ${relativeTime(card.edited)}` : ''
			].filter(Boolean)}
			onClick={onOpen}
		/>
	);
};

/**
 * A card's page or database icon: its emoji, else the page or table glyph. An image icon shows the glyph too, since
 * only an open workspace's files are served to the window.
 */
const CardIcon: React.FC<{ card: PageCard; className?: string }> = (props) => {
	const { card, className } = props;
	const emoji = emojiOf(card.icon);
	if (emoji != null) {
		return (
			<span aria-hidden className={cn('icon-glyph', className)}>
				<span>{emoji}</span>
			</span>
		);
	}
	const Glyph = card.isDatabase ? Table2Icon : FileTextIcon;
	return (
		<span aria-hidden className={cn('icon-glyph text-faint', className)}>
			<Glyph className="size-full [--icon-stroke:var(--icon-stroke-large)]" />
		</span>
	);
};

function emojiOf(icon: Icon | null): string | null {
	return icon != null && !icon.isFile ? icon.value : null;
}

/** A workspace's name: as its glimpse read it, else its folder's */
function glimpseName(state: TGlimpseState | undefined, path: string): string {
	return state?.status === 'ready'
		? state.glimpse.name
		: (path.split('/').findLast(Boolean) ?? path);
}

const LOADING: TGlimpseState = { status: 'loading' };

// Pages in Recently visited at most, two rows of Home's column
const RECENT_LIMIT = 6;
