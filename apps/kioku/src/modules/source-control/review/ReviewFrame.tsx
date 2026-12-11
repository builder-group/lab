import React from 'react';
import {
	Button,
	EllipsisIcon,
	IconButton,
	Menu,
	MenuContent,
	MenuItem,
	MenuSwitchItem,
	MenuTrigger,
	ToolbarCapsule,
	Tooltip,
	WindowHeader
} from '@/components';
import { cn } from '@/lib';
import { PAGE_TITLE, PageFrame } from '@/ui';
import {
	opensPage,
	openTargetOf,
	ownerPath,
	pageSettings,
	usePageFile,
	useWorkspace,
	type TOpenTarget,
	type TPageIcon,
	type TReviewTarget
} from '../../workspace';
import { ActorMark, ActorStack } from '../ActorMark';
import { authorWords, type TAuthor } from '../authors';
import { ADDED_WORDS } from '../change-colors';
import { PageModeTabs } from './PageModeTabs';
import type { TReviewSettings } from './use-review-settings';

/**
 * A review reads as the page with its changes marked, under one header row as Notion's and Google Docs' version history
 * have it: on the left who did what and when, "[mark] Claude Code edited Life Hub · Today at 09:24", the page's name
 * opening it, and the who, when and why in full on hovering the author; on the right `controls`, ⌄ choices such as
 * Compared with drawn as text the way a bar's ⌄ buttons are, then Page or Markdown, `PageModeTabs`, then the `tools`
 * and a ⋯ menu for the rest on one plate, as a page's bar has its buttons: a change's Discard and a version's Restore
 * alike, one header for both. The two segmented groups sit together at the end, so a choice's text growing to their
 * left never moves them, and the ⋯ shows in both modes, its Side by side only for Markdown, so switching never moves
 * the switch. Markdown shows across the content's whole width. There is no close button: the tab closes it, as any tab.
 * Its marks take the colors of what happened, see `change-colors.ts`.
 */
export const ReviewFrame: React.FC<TReviewFrameProps> = (props) => {
	const {
		target,
		authors,
		activity,
		details,
		settings,
		controls,
		tools,
		menu,
		hasModes = true,
		isFullWidth = false,
		children
	} = props;
	const workspace = useWorkspace();
	// Markdown is a code editor's diff across the content area's whole width, as VS Code's is, under the tabs, which stay
	// where Page has them
	const isSource = hasModes && settings.mode === 'markdown';
	const isWide = props.isWide ?? false;
	const line = activity ?? defaultActivity(target);
	// A database's `database.yaml` names and opens its database
	const owner = line.page == null ? null : ownerPath(line.page);
	const canOpen = owner != null && workspace.tree.has(owner);
	const isSplit = settings.diffStyle === 'split';
	const hasMenu = canOpen || hasModes || menu != null;
	return (
		<>
			<WindowHeader
				className="pl-4"
				trailing={
					<div className="flex shrink-0 items-center gap-1.5">
						{controls}
						{hasModes ? (
							<PageModeTabs mode={settings.mode} onModeChange={settings.setMode} />
						) : null}
						{tools != null || hasMenu ? (
							<ToolbarCapsule aria-label="Review">
								{tools}
								{hasMenu ? (
									<Menu>
										<MenuTrigger
											render={
												<IconButton label="Review actions">
													<EllipsisIcon />
												</IconButton>
											}
										/>
										<MenuContent align="end" className="min-w-(--w-menu-sm)">
											{canOpen && owner != null ? (
												<MenuItem onClick={(e) => workspace.tabs.open(owner, openTargetOf(e))}>
													Open page
												</MenuItem>
											) : null}
											{menu}
											{hasModes ? (
												<MenuSwitchItem
													isDisabled={!isSource}
													checked={isSplit}
													onCheckedChange={(isOn) =>
														settings.setDiffStyle(isOn ? 'split' : 'unified')
													}
												>
													Side by side
												</MenuSwitchItem>
											) : null}
										</MenuContent>
									</Menu>
								) : null}
							</ToolbarCapsule>
						) : null}
					</div>
				}
			>
				<ActivityLine
					authors={authors}
					activity={line}
					details={details}
					canOpen={canOpen}
					onOpen={(target) => owner != null && workspace.tabs.open(owner, target)}
				/>
			</WindowHeader>
			<div className="@container relative min-h-0 flex-1 overflow-y-auto">
				<PageFrame
					width={isWide ? 'wide' : isFullWidth ? 'full' : 'page'}
					className={cn('pt-4', isSource && 'pb-0')}
				>
					{isSource ? null : children}
				</PageFrame>
				{isSource ? <div className="pb-24">{children}</div> : null}
			</div>
		</>
	);
};

interface TReviewFrameProps {
	target: TReviewTarget;
	/** Who made the change, the first leading */
	authors: TAuthor[];
	/** What the header says happened; by default the target's own words, such as "Changed on both devices" */
	activity?: TActivity;
	/** Who, when and why, shown on hovering the author */
	details: React.ReactNode;
	settings: TReviewSettings;
	/** ⌄ choices before the plate of tools, such as Compared with, as the bar's `ToolbarMenuButton`s */
	controls?: React.ReactNode;
	/** Actions on one plate with the ⋯ menu, as a page's are: a change's Discard as a glyph, a version's Restore labeled */
	tools?: React.ReactNode;
	/** More items for the ⋯ menu, after Open page */
	menu?: React.ReactNode;
	/** The wide frame, for two columns side by side, such as a conflict's two devices */
	isWide?: boolean;
	/** The page's own Full width, so a version shows as wide as the page does */
	isFullWidth?: boolean;
	/** Whether the Page or Markdown tabs show; `false` for a screen without a page to show either way */
	hasModes?: boolean;
	children: React.ReactNode;
}

/** A line of activity: who, what they did, the page it was done to, and when */
export interface TActivity {
	/** "You", "Claude Code", "Claude Code and you", or a whole phrase such as "Changed on both devices" */
	who: string;
	/** Whether `who` names every author, whose marks then lead the line overlapping, rather than the lead alone */
	isEveryone?: boolean;
	/** "edited", "created", "saved a version" */
	did?: string | null;
	/** The page it was done to, named after `did` and opening it */
	page?: string | null;
	/** "Today at 09:24", "5 min ago" or "Not in a version yet" */
	when?: string | null;
}

function defaultActivity(target: TReviewTarget): TActivity {
	switch (target.kind) {
		case 'conflict':
			return { who: 'Changed on both devices', page: target.path };
		case 'version':
			return { who: target.message, page: null };
		default:
			return { who: 'Changes', page: target.path };
	}
}

/**
 * The header's left side: the author's mark and name, which name everyone and their reasons on hover, then what they
 * did, the page as a link to open it, and when
 */
const ActivityLine: React.FC<TActivityLineProps> = (props) => {
	const { authors, activity, details, canOpen, onOpen } = props;
	const workspace = useWorkspace();
	const lead = authors[0];
	const who = (
		<span className="flex min-w-0 shrink-0 items-center gap-2">
			{activity.isEveryone === true && authors.length > 1 ? (
				<ActorStack authors={authors} size="header" hasTooltips={false} />
			) : lead != null ? (
				<ActorMark author={lead} size="header" hasTooltip={false} />
			) : null}
			<span className="text-base-content font-medium">{activity.who}</span>
		</span>
	);
	return (
		<div className="flex min-w-0 items-center gap-1 text-sm">
			{details != null ? (
				<Tooltip content={details} className="max-w-sm text-left">
					<span
						tabIndex={0}
						aria-label={`Changed by ${authors.map((a) => authorWords(a)).join(', ')}`}
						className="focus-visible:outline-ring flex min-w-0 rounded outline-none"
					>
						{who}
					</span>
				</Tooltip>
			) : (
				who
			)}
			{activity.did != null ? (
				<>
					{' '}
					<span className="text-base-content shrink-0">{activity.did}</span>
				</>
			) : null}{' '}
			{activity.page != null ? (
				canOpen ? (
					<Button
						variant="bare"
						size="auto"
						{...opensPage(onOpen)}
						title="Open page"
						// A block, as its title ends in an ellipsis
						className="text-base-content focus-visible:outline-ring inline-block min-w-0 shrink truncate font-medium underline-offset-2 hover:underline"
					>
						{workspace.tree.pageTitle(ownerPath(activity.page))}
					</Button>
				) : (
					<span className="text-base-content min-w-0 truncate font-medium">
						{workspace.tree.pageTitle(ownerPath(activity.page))}
					</span>
				)
			) : null}{' '}
			{activity.when != null ? (
				<span className="text-subtle ml-1 shrink-0 tabular-nums">{activity.when}</span>
			) : null}
		</div>
	);
};

interface TActivityLineProps {
	authors: TAuthor[];
	activity: TActivity;
	details: React.ReactNode;
	canOpen: boolean;
	onOpen: (target: TOpenTarget) => void;
}

/** Whether a page's text says Full width, as the page reads it */
export function useIsFullWidth(text: string | null | undefined): boolean {
	const file = usePageFile(text);
	return file != null && pageSettings(file.properties).isFullWidth;
}

/** Who made a change and why, for the authors' hover: a line per author, each agent's reasons below its name */
export const AuthorDetails: React.FC<{ lines: TAuthorLine[] }> = (props) => {
	const { lines } = props;
	return (
		<span className="flex flex-col gap-1.5 py-0.5">
			{lines.map((line) => (
				<span key={line.who} className="flex flex-col">
					<span>
						{line.who}
						{line.when != null ? (
							<span className="text-subtle font-normal"> · {line.when}</span>
						) : null}
					</span>
					{line.notes.map((note) => (
						<span key={note} className="text-muted font-normal">
							{note}
						</span>
					))}
				</span>
			))}
		</span>
	);
};

export interface TAuthorLine {
	who: string;
	when?: string | null;
	notes: string[];
}

/**
 * How a review shows a page as the page does: its header with its icon and `title`, and its Markdown read-only
 * through the page's own renderer, every block of it shown but a leading heading that is the title, with its changes
 * against `before` marked when given. The
 * page module uses this one, so the shell provides both from it, see `Workbench`.
 */
export interface TPageRender {
	header: (path: string, icon: TPageIcon | null, title: React.ReactNode) => React.ReactNode;
	markdown: (path: string, markdown: string, options?: TPageRenderOptions) => React.ReactNode;
}

/** How `TPageRender.markdown` reads its Markdown */
export interface TPageRenderOptions {
	/** The part's text before a change, whose changes it marks */
	before?: string;
	/**
	 * The Markdown is the page's body from its start, and its leading level-1 heading is the page's title, Rust's
	 * `PageFile.isHeadingTitle`, which shows apart from it, so the heading doesn't show as a block too
	 */
	isHeadingTitle?: boolean;
}

export const PageRenderContext = React.createContext<TPageRender | null>(null);

/**
 * A page as a text of it has it, like the page shows it: its icon and title in the page's header, then `children`
 * as its body. A page renamed from `from` shows its old title struck through before the new one, as a property's
 * change reads.
 */
export const PageSnapshot: React.FC<TPageSnapshotProps> = (props) => {
	const { path, from, text, children } = props;
	const workspace = useWorkspace();
	const render = React.use(PageRenderContext);
	const file = usePageFile(text);
	const icon = file?.icon ?? null;
	const isRetitled =
		from != null && workspace.tree.pageTitle(from) !== workspace.tree.pageTitle(path);
	const title = (
		<h1 className={PAGE_TITLE}>
			{isRetitled ? (
				<>
					<del className="text-subtle mr-3 line-through">{workspace.tree.pageTitle(from)}</del>
					<ins className={ADDED_WORDS}>{workspace.tree.pageTitle(path)}</ins>
				</>
			) : (
				workspace.tree.pageTitle(path)
			)}
		</h1>
	);
	return (
		<>
			{render == null ? title : render.header(path, icon, title)}
			<div className="mt-4">{children}</div>
		</>
	);
};

interface TPageSnapshotProps {
	path: string;
	/** The path it had before, for a renamed page */
	from?: string | null;
	text: string | null;
	children: React.ReactNode;
}
