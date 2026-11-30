import { Columns2, X } from 'lucide-react';
import React from 'react';
import {
	IconButton,
	PAGE_TITLE,
	PageFrame,
	SegmentedControl,
	Tooltip,
	WindowHeader
} from '@/components';
import {
	frontmatterText,
	ownerPath,
	pageTitle,
	parsePageFile,
	useWorkspace,
	type TReviewTarget
} from '../workspace';
import { AuthorStack } from './AuthorAvatar';
import { authorTint, type TAuthor } from './authors';
import type { TReviewSettings } from './use-review-settings';

/**
 * A review reads as the page with its changes marked. The header says where it is, Folder › Page › Changes, and
 * holds everything else on the right: `controls`, Page or Markdown when there is a page, who made the change with `details` on hover,
 * `actions` and Close. The marks take the colour of `authors[0]`, an agent's own hue for an agent.
 */
export const ReviewFrame: React.FC<TReviewFrameProps> = (props) => {
	const {
		target,
		authors,
		details,
		settings,
		controls,
		actions,
		hasModes = true,
		children
	} = props;
	const workspace = useWorkspace();
	const renderCrumb = React.use(ReviewCrumbContext);
	const isWide =
		props.isWide ?? (hasModes && settings.mode === 'markdown' && settings.diffStyle === 'split');
	const tint = authorTint(authors[0]);
	const label =
		target.kind === 'version'
			? target.message
			: target.kind === 'conflict'
				? 'Changed on both devices'
				: 'Changes';
	return (
		<>
			<WindowHeader
				className="pr-1.5 pl-4"
				trailing={
					<div className="flex shrink-0 items-center gap-1">
						{controls}
						{hasModes && settings.mode === 'markdown' ? (
							<IconButton
								label={settings.diffStyle === 'split' ? 'Show in one column' : 'Show side by side'}
								data-selected={settings.diffStyle === 'split' ? '' : undefined}
								onClick={() =>
									settings.setDiffStyle(settings.diffStyle === 'split' ? 'unified' : 'split')
								}
							>
								<Columns2 />
							</IconButton>
						) : null}
						{hasModes ? (
							<SegmentedControl
								value={settings.mode}
								onValueChange={settings.setMode}
								options={MODES}
							/>
						) : null}
						{/* Your own change needs no avatar, as in Changes */}
						{authors.some((author) => author.kind !== 'you') ? (
							<Tooltip content={details} className="max-w-sm text-left">
								<span
									role="img"
									tabIndex={0}
									aria-label={`Changed by ${authors.map(authorLabel).join(', ')}`}
									className="focus-visible:outline-ring mx-1 flex rounded outline-none"
								>
									<AuthorStack authors={authors} size="sm" hasTooltips={false} />
								</span>
							</Tooltip>
						) : null}
						{actions}
						<IconButton label="Close" shortcut="⌘W" onClick={() => workspace.closeReview()}>
							<X />
						</IconButton>
					</div>
				}
			>
				{renderCrumb?.(target.path == null ? null : ownerPath(target.path), label) ?? (
					<span className="text-foreground truncate px-2 text-sm">{label}</span>
				)}
			</WindowHeader>
			<div className="@container relative min-h-0 flex-1 overflow-y-auto">
				<PageFrame width={isWide ? 'wide' : 'page'} className="pt-4">
					<div style={tint.style} className={tint.className}>
						{children}
					</div>
				</PageFrame>
			</div>
		</>
	);
};

interface TReviewFrameProps {
	target: TReviewTarget;
	/** Who made the change, the first leading */
	authors: TAuthor[];
	/** Who, when and why, shown on hovering the authors */
	details: React.ReactNode;
	settings: TReviewSettings;
	/** Controls before Page or Markdown, such as what a version is compared with */
	controls?: React.ReactNode;
	actions?: React.ReactNode;
	/** The wide frame, for two columns side by side; Markdown side by side gets it without asking */
	isWide?: boolean;
	/** Whether Page or Markdown shows; `false` for a screen without a page to show either way */
	hasModes?: boolean;
	children: React.ReactNode;
}

const MODES = [
	{ value: 'page', label: 'Page' },
	{ value: 'markdown', label: 'Markdown' }
] as const;

function authorLabel(author: TAuthor): string {
	return author.kind === 'outside' ? 'something outside Kioku' : author.name;
}

/** The header's crumbs for a review: the page's parents and the page, each opening its page, then `label` */
export const ReviewCrumbContext = React.createContext<
	((path: string | null, label: string) => React.ReactNode) | null
>(null);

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
							<span className="text-muted-foreground-2 font-normal"> · {line.when}</span>
						) : null}
					</span>
					{line.notes.map((note) => (
						<span key={note} className="text-muted-foreground-1 font-normal">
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
 * through the page's own renderer, with its changes against `before` marked when given. The page module uses this
 * one, so the shell provides both from it, see `Workbench`.
 */
export interface TPageRender {
	header: (path: string, icon: string | null, title: React.ReactNode) => React.ReactNode;
	markdown: (path: string, markdown: string, before?: string) => React.ReactNode;
}

export const PageRenderContext = React.createContext<TPageRender | null>(null);

/**
 * A page as a text of it has it, like the page shows it: its icon and title in the page's header, then `children`
 * as its body. A page renamed from `from` shows its old title struck through before the new one, as a property's
 * change reads.
 */
export const PageSnapshot: React.FC<TPageSnapshotProps> = (props) => {
	const { path, from, text, children } = props;
	const render = React.use(PageRenderContext);
	const icon = text == null ? null : frontmatterText(parsePageFile(text).properties, 'icon');
	const isRetitled = from != null && pageTitle(from) !== pageTitle(path);
	const title = (
		<h1 className={PAGE_TITLE}>
			{isRetitled ? (
				<>
					<del className="text-muted-foreground-2 mr-3 line-through">{pageTitle(from)}</del>
					<ins className="bg-diff-add-emphasis rounded-sm no-underline">{pageTitle(path)}</ins>
				</>
			) : (
				pageTitle(path)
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
