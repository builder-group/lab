import { useEventCallback } from 'feature-react/state';
import React from 'react';
import {
	Button,
	copyText,
	Menu,
	MenuContent,
	MenuGroup,
	MenuItem,
	MenuLabel,
	MenuTrigger,
	tellError,
	Toolbar,
	ToolbarMenuButton
} from '@/components';
import { commands, type EmbedTarget, type Shown, type ViewBlockChange } from '@/environment';
import { ViewBlockView } from '../database';
import {
	KernelEditor,
	sliceBytes,
	type TDatabaseViewProps,
	type TEmbedProps,
	type TKernelEditorHandle,
	type TReferencesCapability,
	type TShownInProps
} from '../editor';
import { PageIcon, useWorkspace, type WorkspaceCx } from '../workspace';
import { linkIcon, linkTitle } from './link-icon';
import { PagePreview } from './PagePreview';

/**
 * The references the blocks of the page at `path` use: anchors and synced blocks, written through the workspace's
 * `references`, and embeds, read from their originals. `around` holds the embeds the page shows in, outermost first,
 * so an embed inside an embed knows what is shown around it.
 */
export function usePageReferences(
	path: string,
	around: readonly Shown[] = NOTHING_AROUND
): TReferencesCapability {
	const workspace = useWorkspace();
	return React.useMemo(() => {
		const references = workspace.references;
		const Embed: React.FC<TEmbedProps> = (props) => (
			<EmbedView {...props} hostPath={path} around={around} />
		);
		const ShownIn: React.FC<TShownInProps> = (props) => <OriginalLabel {...props} path={path} />;
		return {
			anchor: (at) => references.anchor(path, at),
			sync: (blocks) => references.sync(path, blocks),
			unsync: (at, anchor) => references.unsync(path, at, anchor),
			deleteOriginal: (at, anchor) => references.deleteOriginal(path, at, anchor),
			copyLink: ({ anchor, isEmbed, target }) => {
				const page = target ?? linkTarget(path);
				const link = `${isEmbed ? '!' : ''}[[${page}${anchor != null ? `#^${anchor}` : ''}]]`;
				void copyText(link, isEmbed ? 'the synced block' : 'the link to the block');
			},
			shownIn: (anchor) => references.shownIn(path, anchor),
			ShownIn,
			Embed
		};
	}, [workspace, path, around]);
}

const NOTHING_AROUND: readonly Shown[] = [];

/** A page's path as a link names it, without `.md` */
function linkTarget(path: string): string {
	return path.replace(/\.md$/i, '');
}

// MARK: - Labels

/**
 * Notion's label over a synced block in its own page, "Editing original", whose menu lists the pages showing it and
 * opens them; "Synced block" while none does
 */
const OriginalLabel: React.FC<TShownInProps & { path: string }> = (props) => {
	const { path, anchor } = props;
	const workspace = useWorkspace();
	const pages = useFollowed(() => workspace.references.shownIn(path, anchor), [path, anchor]);
	if (pages == null || pages.length === 0) {
		return (
			<Toolbar variant="block" aria-label="Synced block">
				<span className={LABEL}>Synced block</span>
			</Toolbar>
		);
	}
	return <PagesMenu label="Editing original" heading={shownInWords(pages.length)} pages={pages} />;
};

/**
 * Notion's label over a copy: how many other pages show its original, its own page among them, whose menu lists them
 * and opens them, the original at its block
 */
const CopyLabel: React.FC<{ hostPath: string; original: string; anchor: string | null }> = (
	props
) => {
	const { hostPath, original, anchor } = props;
	const workspace = useWorkspace();
	const copies = useFollowed(
		() => workspace.references.shownIn(original, anchor),
		[original, anchor]
	);
	if (copies == null) {
		return null;
	}
	const others = copies.filter((page) => page !== hostPath);
	const count = others.length + (original !== hostPath ? 1 : 0);
	const label = `Synced to ${count === 1 ? '1 other page' : `${String(count)} other pages`}`;
	return (
		<PagesMenu
			label={label}
			original={{ path: original, anchor }}
			heading={shownInWords(others.length)}
			pages={others}
		/>
	);
};

const PagesMenu: React.FC<{
	label: string;
	heading: string;
	pages: readonly string[];
	original?: { path: string; anchor: string | null };
}> = (props) => {
	const { label, heading, pages, original } = props;
	const workspace = useWorkspace();
	return (
		<Toolbar variant="block" aria-label="Synced block">
			<Menu>
				{/* A content toolbar's menu button, as Turn into's over selected text */}
				<MenuTrigger render={<ToolbarMenuButton />}>{label}</MenuTrigger>
				<MenuContent align="end">
					{original != null ? (
						<MenuGroup>
							<MenuLabel>Original</MenuLabel>
							<PageRow
								workspace={workspace}
								path={original.path}
								onOpen={() => openAt(workspace, original.path, original.anchor)}
							/>
						</MenuGroup>
					) : null}
					{pages.length > 0 ? (
						<MenuGroup>
							<MenuLabel>{heading}</MenuLabel>
							{pages.map((page) => (
								<PageRow
									key={page}
									workspace={workspace}
									path={page}
									onOpen={() => workspace.tabs.open(page)}
								/>
							))}
						</MenuGroup>
					) : null}
				</MenuContent>
			</Menu>
		</Toolbar>
	);
};

const PageRow: React.FC<{ workspace: WorkspaceCx; path: string; onOpen: () => void }> = (props) => {
	const { workspace, path, onOpen } = props;
	return (
		<MenuItem onClick={onOpen}>
			<PageIcon path={path} />
			<span className="truncate">{workspace.tree.pageTitle(path)}</span>
		</MenuItem>
	);
};

function shownInWords(count: number): string {
	return count === 1 ? 'Shown in 1 page' : `Shown in ${String(count)} pages`;
}

/** Opens the page at `path` in the tab, at its block anchored `anchor` */
function openAt(workspace: WorkspaceCx, path: string, anchor: string | null): void {
	workspace.$reveal.set(anchor != null ? { path, anchor } : null);
	workspace.tabs.open(path);
}

// A label that does nothing, a toolbar's text rather than a button's look, as a Mermaid diagram's language
const LABEL = 'text-muted px-2 text-sm whitespace-nowrap select-none';

// MARK: - Embeds

/** What an embed shows, read again whenever its original changes, or any page while it shows why it shows nothing */
const EmbedView: React.FC<TEmbedProps & { hostPath: string; around: readonly Shown[] }> = (
	props
) => {
	const { target, block, hostPath, around, readOnly, onPoint } = props;
	const workspace = useWorkspace();
	const link = block != null ? `${target}#^${block}` : target;
	const [shown, setShown] = React.useState<TShown | null>(null);
	const shownPath = shown != null && 'path' in shown.target ? shown.target.path : null;
	const shownAnchor = shown?.target.kind === 'block' ? shown.target.anchor : null;
	// The page it shows, whose changes it reads again; while it shows nothing, any change may be what it waits for
	const shownPathRef = React.useRef(shownPath);
	React.useEffect(() => {
		shownPathRef.current = shownPath;
	});
	// What its text shows inside, the same while it shows the same, so the embeds in it aren't made again
	const inside = React.useMemo(
		() => (shownPath != null ? [...around, { path: shownPath, anchor: shownAnchor }] : around),
		[around, shownPath, shownAnchor]
	);

	React.useEffect(() => {
		let isCurrent = true;
		let timer = 0;
		const read = async (): Promise<void> => {
			const next = await workspace.references.readEmbed(hostPath, link, around);
			const markdown = await shownMarkdown(next);
			if (isCurrent) {
				// A read that finds what shows already, such as after a change elsewhere in its page, changes nothing
				setShown((current) =>
					current != null && isSameShown(current, next, markdown)
						? current
						: { target: next, markdown }
				);
			}
		};
		const readSoon = (paths: readonly string[]): void => {
			const path = shownPathRef.current;
			const isShown =
				path == null || paths.some((p) => p === '' || p === path || path.startsWith(`${p}/`));
			if (isShown) {
				window.clearTimeout(timer);
				timer = window.setTimeout(() => void read().catch(console.error), 50);
			}
		};
		void read().catch((error: unknown) => tellError("Couldn't show the synced block", error));
		const stopWrites = workspace.openPages.onWritten(readSoon);
		const stopFiles = workspace.onFilesChanged((change) => readSoon(change.paths));
		return () => {
			isCurrent = false;
			window.clearTimeout(timer);
			stopWrites();
			stopFiles();
		};
	}, [workspace, hostPath, link, around]);

	if (shown == null) {
		return (
			<div
				// size: the room an embed takes while it loads, a line of page text
				className="min-h-6"
			/>
		);
	}
	const { target: what, markdown } = shown;
	if (what.kind === 'block' || what.kind === 'page') {
		const anchor = what.kind === 'block' ? what.anchor : null;
		return (
			<div
				className="kioku-embed relative"
				data-embed-root=""
				onClick={(event) => {
					// Text opens the original at the block in the side peek; views, links and buttons do what they do, and so
					// do the menus they open, whose clicks React brings here too
					const clicked = event.target as HTMLElement;
					const isText =
						event.currentTarget.contains(clicked) && clicked.closest(INTERACTIVE) == null;
					if (isText) {
						workspace.peekPage(what.path, anchor);
					}
				}}
			>
				<div className="kioku-synced-label">
					<CopyLabel hostPath={hostPath} original={what.path} anchor={anchor} />
				</div>
				<EmbeddedText
					key={what.path}
					path={what.path}
					anchor={anchor}
					text={what.text}
					markdown={markdown ?? ''}
					around={inside}
					readOnly={readOnly}
				/>
			</div>
		);
	}
	return (
		<p
			// size: a line saying why nothing shows, tall enough for its button
			className="text-subtle flex min-h-8 items-center gap-2 px-1 text-sm"
		>
			<span className="min-w-0 flex-1 truncate">{whyNothing(workspace, what, target)}</span>
			{what.kind === 'blockMissing' && what.foundIn != null ? (
				<Button
					variant="ghost"
					isDisabled={readOnly}
					onClick={() => what.foundIn != null && onPoint(linkTarget(what.foundIn))}
				>
					Show it here
				</Button>
			) : null}
		</p>
	);
};

interface TShown {
	target: EmbedTarget;
	/** What it shows as Markdown, `null` while it shows nothing */
	markdown: string | null;
}

function isSameShown(shown: TShown, target: EmbedTarget, markdown: string | null): boolean {
	return shown.markdown === markdown && JSON.stringify(shown.target) === JSON.stringify(target);
}

// What a click in a copy's text leaves to itself rather than opening the original
const INTERACTIVE =
	'a, button, input, textarea, select, [role="menu"], [role="dialog"], .kioku-view-block';

/** Why an embed shows nothing, in a line, as Notion says it */
function whyNothing(workspace: WorkspaceCx, target: EmbedTarget, written: string): string {
	switch (target.kind) {
		case 'blockMissing':
			return target.foundIn != null
				? `The original block is in “${workspace.tree.pageTitle(target.foundIn)}” now`
				: 'The original block was deleted';
		case 'missing':
			return `There's no page “${written}”`;
		case 'ambiguous':
			return `More than one page is called “${written}”`;
		case 'cycle':
			return "A synced block can't show itself";
		case 'tooDeep':
			return 'Too many synced blocks inside each other to show this one';
		default:
			return '';
	}
}

/**
 * What an embed shows, as Markdown its page's renderer reads: a block's bytes, its lines after the first without the
 * indent or prefix its place in the page gave them, or a page's text without its frontmatter
 */
async function shownMarkdown(target: EmbedTarget): Promise<string | null> {
	if (target.kind === 'page') {
		return (await commands.readPageFile(target.text)).body;
	}
	if (target.kind !== 'block') {
		return null;
	}
	const { text, span } = target;
	const lineStart = sliceBytes(text, 0, span.start).lastIndexOf('\n') + 1;
	const before = sliceBytes(text, 0, span.start);
	const prefix = before.slice(lineStart);
	return sliceBytes(text, span.start, span.end)
		.split('\n')
		.map((line, index) => (index > 0 && line.startsWith(prefix) ? line.slice(prefix.length) : line))
		.join('\n');
}

/**
 * The original's blocks through its page's renderer, read-only; its views work, each change written into the
 * original's fence, so every page showing it shows the change. New text from the original goes into the renderer in
 * place.
 */
const EmbeddedText: React.FC<{
	path: string;
	anchor: string | null;
	/** The original's page as read, which `markdown` shows of */
	text: string;
	markdown: string;
	around: readonly Shown[];
	readOnly: boolean;
}> = (props) => {
	const { path, anchor, text, markdown, around, readOnly } = props;
	const workspace = useWorkspace();
	const handleRef = React.useRef<TKernelEditorHandle | null>(null);
	const references = usePageReferences(path, around);
	// The page's text a view's change is made from, read when it is made, so the views aren't made again with each text
	const currentText = useEventCallback(() => text);
	const DatabaseView = React.useMemo(
		() => embeddedViews(workspace, path, anchor, currentText, readOnly),
		[workspace, path, anchor, currentText, readOnly]
	);
	React.useEffect(() => {
		void handleRef.current?.receive(markdown);
	}, [markdown]);
	return (
		<KernelEditor
			initial={markdown}
			path={path}
			readOnly
			isPart
			handleRef={handleRef}
			onChange={() => {}}
			onOpenLink={(value) => void workspace.openLink(value, 'current-tab', path)}
			watchLinkIcon={(value, onIcon) =>
				workspace.links.watch(path, value, (link) =>
					onIcon(linkIcon(workspace, link), linkTitle(workspace, link))
				)
			}
			imageUrl={(src) => workspace.media.url(path, src) ?? src}
			DatabaseView={DatabaseView}
			references={references}
			PagePreview={PagePreview}
			lastEdit={async () => null}
			moveTo={async () => {
				throw new Error("A synced block's copy moves its line, not the original's blocks");
			}}
		/>
	);
};

/**
 * The database view of an embed: rows edit as anywhere, and a change of the view is written into the original's
 * fence, the `view`th view block of the blocks it shows, counted in page order as Rust counts them in `text`, the
 * original's page as the embed shows it
 */
function embeddedViews(
	workspace: WorkspaceCx,
	path: string,
	anchor: string | null,
	text: () => string,
	readOnly: boolean
): React.FC<TDatabaseViewProps> {
	const EmbeddedView: React.FC<TDatabaseViewProps> = (props) => {
		const { source, isSelected } = props;
		const ref = React.useRef<HTMLDivElement>(null);
		const writeChange = (tab: number | null, change: ViewBlockChange): Promise<void> =>
			workspace.references.editEmbeddedView(
				path,
				{ anchor, view: viewIndex(ref.current), tab },
				text(),
				change
			);
		return (
			<div ref={ref}>
				<ViewBlockView
					source={source}
					thisPath={path}
					readOnly={readOnly}
					isSelected={isSelected}
					onSourceChange={() => {}}
					onRemove={() => {}}
					writeChange={writeChange}
				/>
			</div>
		);
	};
	return EmbeddedView;
}

/** The place of the view block drawing `element` among the view blocks of its embed, in page order */
function viewIndex(element: HTMLElement | null): number {
	const own = element?.closest('.kk-block');
	const root = element?.closest('[data-embed-root]');
	if (own == null || root == null) {
		return 0;
	}
	const views = [...root.querySelectorAll('.kk-block.kioku-view-block')].filter(
		(view) => view.closest('[data-embed-root]') === root
	);
	return Math.max(0, views.indexOf(own));
}

// MARK: - Following

/** What `read` answers, read again after every write of the window and change on disk */
function useFollowed<T>(read: () => Promise<T>, deps: React.DependencyList): T | null {
	const workspace = useWorkspace();
	const [value, setValue] = React.useState<T | null>(null);
	const readNow = useEventCallback(read);
	React.useEffect(() => {
		let isCurrent = true;
		let timer = 0;
		const load = (): void => {
			readNow().then(
				(next) => isCurrent && setValue(next),
				(error: unknown) => console.error(error)
			);
		};
		const loadSoon = (): void => {
			window.clearTimeout(timer);
			timer = window.setTimeout(load, 200);
		};
		load();
		const stopWrites = workspace.openPages.onWritten(loadSoon);
		const stopFiles = workspace.onFilesChanged(loadSoon);
		return () => {
			isCurrent = false;
			window.clearTimeout(timer);
			stopWrites();
			stopFiles();
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [workspace, ...deps]);
	return value;
}
