import React from 'react';
import {
	Button,
	CopyIcon,
	copyText,
	FolderOpenIcon,
	IconButton,
	PathText,
	SidebarRow,
	Tooltip
} from '@/components';
import {
	commands,
	isNative,
	type Backlink,
	type LastEdit,
	type PropertyChanges,
	type PropertyLink
} from '@/environment';
import { cn, count, fullDay, fullTime } from '@/lib';
import { plainNames, PlainPropertyList } from '../database';
import type { TKernelEditorHandle } from '../editor';
import { PageHistory } from '../source-control';
import {
	isPeekClick,
	openTargetOf,
	PageIcon,
	parentPath,
	useFilesChanged,
	useWorkspace
} from '../workspace';
import { PageContents } from './PageContents';
import { useEditorValue } from './use-editor-value';
import { editAuthor, useLastEdit, usePageCreated } from './use-page-edits';

/** The page panel's two views: the page's Properties, Info, Linked from and History; or its headings */
export type TPagePanelView = 'info' | 'contents';

/** Where the window shows the page panel, given to the `PageView` or `DatabasePage` in front while it shows */
export interface TPagePanelSlot {
	/** The panel's body, which the page renders its view into */
	element: HTMLElement;
	view: TPagePanelView;
	/** Bumped to bring History into view with its newest row selected */
	historyFocus: number;
}

/**
 * The body of a page's panel. Info lists, in one scroll: the page's own properties when it is a plain page (a row
 * keeps them under its title), when it was modified and made and by whom, its words and path, the pages that link to
 * it, and its history at the bottom. Contents lists its headings.
 */
export const PagePanel: React.FC<TPagePanelProps> = (props) => {
	const { path, slot, editor, properties, history } = props;
	if (slot.view === 'contents') {
		return <PageContents editor={editor} />;
	}
	return (
		<div className="flex flex-col pb-4">
			{properties != null ? <PropertiesSection path={path} {...properties} /> : null}
			<InfoSection path={path} isFirst={properties == null}>
				<WordsRow editor={editor} />
			</InfoSection>
			<LinkedFromSection path={path} />
			<HistorySection path={path} focus={slot.historyFocus} {...history} />
		</div>
	);
};

interface TPagePanelProps {
	path: string;
	slot: TPagePanelSlot;
	/** The page's editor once it is ready, for the words and headings as typed */
	editor: TKernelEditorHandle | null;
	/** A plain page's frontmatter and how to change it, `null` for a row, whose properties are under its title */
	properties: TPanelProperties | null;
	/** The version History shows in place of the page, and how to show another or the page again */
	history: { shown: string | null; onShow: (id: string | null) => void };
}

interface TPanelProperties {
	values: Record<string, unknown>;
	links: Record<string, PropertyLink[]>;
	readOnly: boolean;
	isUnreadable: boolean;
	onChange: (changes: PropertyChanges) => void;
}

/**
 * The body of a database's panel, its page's Info as a row's is: when it was changed and made and by whom, its
 * folder, the pages that link to it and its history. Its title, icon and cover are on its page, and its properties in
 * its views, as in Notion, so it has no Properties, and no Contents, having no headings. A version in its History
 * opens its review in Versions.
 */
export const DatabasePanel: React.FC<{ folder: string; slot: TPagePanelSlot }> = (props) => {
	const { folder, slot } = props;
	return (
		<div className="flex flex-col pb-4">
			<InfoSection path={folder} isFirst />
			<LinkedFromSection path={folder} />
			<HistorySection path={folder} focus={slot.historyFocus} />
		</div>
	);
};

// MARK: - Sections

/**
 * The panel's one text size, its rows': labels in the secondary color and values in the label color, as a pane's
 * rows are, at the Mac's sidebar size as the panel's lists are, 13 at the default. Only a section's heading is 11, as
 * the sidebar's section bands are.
 */
const PANEL_TEXT = 'text-(length:--row-text) leading-(--row-leading)';

/**
 * A row's name, in the panel's one column of names, so Info's values start at the x Properties' do, all left-aligned, as
 * Get Info's and Notion's property list's
 */
// size: Notion's 28px property line, the panel's names and values alike at every sidebar size
const NAME = cn(
	'text-subtle flex h-(--h-row) w-(--w-panel-name) shrink-0 items-center px-2',
	PANEL_TEXT
);

const Section: React.FC<{
	label: string | null;
	count?: number;
	isFirst?: boolean;
	/** The heading names the region only, where the tab above already says it, such as Info under the Info tab */
	isHeadingHidden?: boolean;
	children: React.ReactNode;
}> = (props) => {
	const { label, count, isFirst = false, isHeadingHidden = false, children } = props;
	return (
		<section
			aria-label={label ?? undefined}
			className={cn('flex flex-col', !isFirst && 'border-separator mt-3 border-t-[0.5px]')}
		>
			{/* On the sidebar's section band, its label at the band's foot, as every list's heading in a side surface */}
			{label != null && !isHeadingHidden ? (
				<h2 className="text-subtle flex h-(--sidebar-section-header) shrink-0 items-end px-2 pb-0.5 text-xs font-semibold select-none">
					{label}
					{count != null && count > 0 ? <span className="text-faint">&nbsp;· {count}</span> : null}
				</h2>
			) : null}
			{children}
		</section>
	);
};

const PropertiesSection: React.FC<{ path: string } & TPanelProperties> = (props) => {
	const { path, values, links, readOnly, isUnreadable, onChange } = props;
	const workspace = useWorkspace();
	const hasAny = plainNames(values).length > 0;
	return (
		// With none yet, only "Add a property" shows, without a header
		<Section label={hasAny || isUnreadable ? 'Properties' : null} isFirst>
			<PlainPropertyList
				path={path}
				values={values}
				links={links}
				readOnly={readOnly}
				isUnreadable={isUnreadable}
				onChange={onChange}
				onOpenLink={(value, e) => {
					if (isPeekClick(e)) {
						void workspace.links.resolve(path, value).then((found) => {
							if (found.kind === 'page') {
								workspace.peekPage(found.path);
							}
						});
					} else {
						void workspace.openLink(value, openTargetOf(e), path);
					}
				}}
			/>
		</Section>
	);
};

/** Edited and Created, then `children`, such as a page's words, then the path with Reveal in Finder and Copy path */
const InfoSection: React.FC<{
	path: string;
	isFirst: boolean;
	children?: React.ReactNode;
}> = (props) => {
	const { path, isFirst, children } = props;
	const workspace = useWorkspace();
	const user = workspace.info.user;
	const edit = useLastEdit(path);
	const created = usePageCreated(path);
	return (
		<Section label="Info" isFirst={isFirst} isHeadingHidden={isFirst}>
			<InfoRow label="Edited">{edit != null ? editLine(edit, user, true) : null}</InfoRow>
			<InfoRow label="Created">{created != null ? editLine(created, user, false) : null}</InfoRow>
			{children}
			<div
				// size: on Notion's 28px property line, as the panel's rows above it
				className="flex h-(--h-row) items-center gap-1 pr-0.5"
			>
				<span className={NAME}>Path</span>
				<Tooltip content={path}>
					{/*
					 * Cut as Finder cuts a path, its folders first, then the name's middle, keeping its extension, so a long
					 * one never runs under the buttons. In the one value column, as the group's other values are.
					 */}
					<span
						aria-label={`Path ${path}`}
						className={cn('text-base-content flex min-w-0 flex-1 px-1.5', PANEL_TEXT)}
					>
						<PathText path={path} isTitled={false} className="flex-1" />
					</span>
				</Tooltip>
				{isNative ? (
					<IconButton
						label="Reveal in Finder"
						onClick={() => void commands.revealInFinder(workspace.root, path)}
					>
						<FolderOpenIcon />
					</IconButton>
				) : null}
				<IconButton
					label="Copy path"
					onClick={() => void copyText(`${workspace.root}/${path}`, 'path')}
				>
					<CopyIcon />
				</IconButton>
			</div>
		</Section>
	);
};

/** A page's words, live as it is typed */
const WordsRow: React.FC<{ editor: TKernelEditorHandle | null }> = (props) => {
	const { editor } = props;
	const words = useEditorValue(editor, (e) => e.words());
	return <InfoRow label="Words">{words != null ? count(words) : null}</InfoRow>;
};

const InfoRow: React.FC<{ label: string; children: React.ReactNode }> = (props) => {
	const { label, children } = props;
	return (
		<div
			role="group"
			aria-label={label}
			// size: Notion's 28px property line, the panel's names and values alike at every sidebar size
			className="flex min-h-(--h-row) items-start gap-1"
		>
			<span className={NAME}>{label}</span>
			{/* Its first line level with the name, the lines after it below */}
			<span
				className={cn(
					'text-base-content flex min-w-0 flex-1 flex-col items-start px-1.5 py-[calc((var(--h-row)-var(--row-leading))/2)] tabular-nums',
					PANEL_TEXT
				)}
			>
				{children ?? (
					// Loading: a bar where the value comes, so nothing jumps when it does, shown only after 150 ms
					<span aria-hidden className="bg-fill-subtle animate-delayed-in my-1 h-2 w-20 rounded" />
				)}
			</span>
		</div>
	);
};

/**
 * "Nov 29, 2026 at 14:02" over who made it, "Claude", with "Not in a version yet" under them while it isn't: a line
 * each, so the panel's 13pt text fits its column without cutting a name
 */
function editLine(edit: LastEdit, user: string, hasTime: boolean): React.ReactNode {
	return (
		<>
			<span className="max-w-full truncate">
				{hasTime ? fullTime(edit.time * 1000) : fullDay(edit.time * 1000)}
			</span>
			<span className="text-muted max-w-full truncate">{editAuthor(edit, user)}</span>
			{edit.isUnsaved ? <span className="text-faint">Not in a version yet</span> : null}
		</>
	);
}

/** Pages shown in Linked from before "Show all" */
const FIRST_LINKS = 8;

const LinkedFromSection: React.FC<{ path: string }> = (props) => {
	const { path } = props;
	const workspace = useWorkspace();
	const backlinks = useBacklinks(path);
	const [isShowingAll, setIsShowingAll] = React.useState(false);
	const shown = isShowingAll ? backlinks : backlinks?.slice(0, FIRST_LINKS);
	return (
		<Section label="Linked from" count={backlinks?.length}>
			{backlinks == null ? (
				<span
					aria-hidden
					className="bg-fill-subtle animate-delayed-in mx-2 my-2.5 h-2 w-1/2 rounded"
				/>
			) : !backlinks.length ? (
				<p className={cn('text-subtle px-2 py-1.5', PANEL_TEXT)}>No pages link here</p>
			) : (
				<div role="list" aria-label="Linked from" className="flex flex-col">
					{shown?.map((link) => (
						<LinkRow
							key={link.path}
							link={link}
							onOpen={(e) => {
								if (isPeekClick(e)) {
									workspace.peekPage(link.path);
								} else {
									workspace.tabs.open(link.path, openTargetOf(e));
								}
							}}
						/>
					))}
					{!isShowingAll && backlinks.length > FIRST_LINKS ? (
						<Button
							variant="bare"
							size="auto"
							onClick={() => setIsShowingAll(true)}
							// size: on Notion's 28px property line, as the panel's rows above it
							className={cn('text-subtle flex h-(--h-row) px-2 font-medium', PANEL_TEXT)}
						>
							Show all {backlinks.length}
						</Button>
					) : null}
				</div>
			)}
		</Section>
	);
};

const LinkRow: React.FC<{ link: Backlink; onOpen: (e: React.MouseEvent) => void }> = (props) => {
	const { link, onOpen } = props;
	const workspace = useWorkspace();
	const folder = parentPath(link.path);
	return (
		<div role="listitem" aria-label={workspace.tree.pageTitle(link.path)} className="list-row">
			{/* The sidebar's row, as every side list's */}
			<SidebarRow onClick={onOpen} title={link.path}>
				<PageIcon path={link.path} size="sidebar" />
				<span className="min-w-0 truncate">{workspace.tree.pageTitle(link.path)}</span>
				{link.property != null ? (
					<span className="text-subtle shrink-0">via {link.property}</span>
				) : null}
				<span className="text-faint ml-auto min-w-0 shrink truncate pl-2">
					{folder.split('/').pop()}
				</span>
			</SidebarRow>
		</div>
	);
};

/**
 * The pages that link to `path`, `null` until the first answer. Read again once files other than the page itself
 * change, a moment after they stop, since the page's own typing never changes what links to it.
 */
function useBacklinks(path: string): Backlink[] | null {
	const workspace = useWorkspace();
	const [loaded, setLoaded] = React.useState<{ path: string; links: Backlink[] } | null>(null);
	const [revision, setRevision] = React.useState(0);
	const timerRef = React.useRef(0);
	useFilesChanged((change) => {
		if (change.paths.some((changed) => changed !== path)) {
			window.clearTimeout(timerRef.current);
			timerRef.current = window.setTimeout(() => setRevision((n) => n + 1), 300);
		}
	});
	React.useEffect(() => () => window.clearTimeout(timerRef.current), []);
	React.useEffect(() => {
		let isCurrent = true;
		commands.backlinks(workspace.root, path).then(
			(links) => {
				if (isCurrent) {
					setLoaded({ path, links });
				}
			},
			(error: unknown) => console.error(error)
		);
		return () => {
			isCurrent = false;
		};
	}, [workspace, path, revision]);
	return loaded?.path === path ? loaded.links : null;
}

const HistorySection: React.FC<THistorySectionProps> = (props) => {
	const { path, focus, shown, onShow } = props;
	const edit = useLastEdit(path);
	const sectionRef = React.useRef<HTMLDivElement>(null);
	React.useEffect(() => {
		if (focus > 0) {
			sectionRef.current?.scrollIntoView({ block: 'nearest' });
		}
	}, [focus]);
	return (
		<div ref={sectionRef}>
			<Section label="History">
				<PageHistory
					path={path}
					waitingSince={edit?.isUnsaved === true ? edit.time * 1000 : null}
					focus={focus}
					shown={shown ?? null}
					onShow={onShow}
				/>
			</Section>
		</div>
	);
};

interface THistorySectionProps {
	path: string;
	focus: number;
	/** A page's version shown in its place and how to show another; without, a version opens its review */
	shown?: string | null;
	onShow?: (id: string | null) => void;
}
