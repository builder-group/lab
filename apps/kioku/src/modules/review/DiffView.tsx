import type { Change } from 'diff';
import React from 'react';
import { cn } from '@/lib';
import { CALLOUT_ICONS, readCalloutLine } from '../blocks';
import { splitParts } from '../versions/hunks';
import {
	blocksOf,
	rowsOf,
	rowText,
	type TChangePart,
	type TDiffBlock,
	type TDiffRow
} from './diff-rows';
import { ViewWords } from './ViewChanges';

/** Shows what changed between two texts, such as a view's YAML, word by word inside edited lines */
export const DiffView: React.FC<TDiffViewProps> = (props) => {
	const { before, after, className } = props;
	const blocks = React.useMemo(
		() => blocksOf(rowsOf(splitParts(before ?? '', after ?? ''), false, true)),
		[before, after]
	);
	if (before === after) {
		return <p className="text-muted-foreground-2 px-3 py-2 text-xs">No differences</p>;
	}
	return (
		<div className={cn('text-[13px] leading-[1.55] break-words whitespace-pre-wrap', className)}>
			<DiffBlocks blocks={blocks} />
		</div>
	);
};

interface TDiffViewProps {
	before: string | null;
	after: string | null;
	className?: string;
}

/**
 * Blocks of a change rendered roughly as the page shows them: callouts in their box, toggles, code and quotes,
 * headings, bullets, checkboxes and page links without their markup. Added text is highlighted and removed text
 * struck through in the diff colours.
 */
export const DiffBlocks: React.FC<TDiffBlocksProps> = (props) => {
	const { blocks, renderPart } = props;
	return blocks.map((block, i) => (
		// Blocks have no identity beyond their order
		// eslint-disable-next-line @eslint-react/no-array-index-key
		<DiffBlockView key={i} block={block} renderPart={renderPart} />
	));
};

interface TDiffBlocksProps {
	blocks: TDiffBlock[];
	/** A change that reads in words, such as a view block or the page's properties */
	renderPart?: (part: TChangePart) => React.ReactNode;
}

const DiffBlockView: React.FC<{ block: TDiffBlock } & Pick<TDiffBlocksProps, 'renderPart'>> = (
	props
) => {
	const { block, renderPart } = props;
	const { rows } = block;
	switch (block.kind) {
		case 'skip': {
			const row = rows[0];
			return row?.kind === 'skip' ? <UnchangedLines lines={row.lines} /> : null;
		}
		case 'part': {
			const row = rows[0];
			return row?.kind === 'part' ? renderPart?.(row.part) : null;
		}
		case 'callout':
			return <CalloutBlock rows={rows} />;
		case 'quote':
			return (
				<div className="border-border-3 my-1 border-l-[3px] pl-3.5">
					<Rows rows={rows} styleOf={(text) => insideQuote(text, false)} />
				</div>
			);
		case 'fence':
			return <FenceBlock rows={rows} />;
		default:
			return <Rows rows={rows} styleOf={null} />;
	}
};

/** A callout as the page draws it: its emoji, on Notion's gray or its own background, the first line as its title */
const CalloutBlock: React.FC<{ rows: TDiffRow[] }> = (props) => {
	const { rows } = props;
	const first = rowText(rows[0] ?? { kind: 'same', text: '', change: null });
	const look = readCalloutLine(first);
	return (
		<div
			style={{
				background: `var(--notion-${look?.background ?? 'gray'}-bg)`,
				color: look?.color != null ? `var(--notion-${look.color})` : undefined
			}}
			className="my-1 flex gap-2 rounded-lg py-4 pr-4 pl-3"
		>
			<span
				aria-hidden
				className="flex h-[1.5em] w-6 shrink-0 items-center justify-center text-[1.25em] leading-none"
			>
				{look?.icon ?? CALLOUT_ICONS['note']}
			</span>
			<div className="min-w-0 flex-1">
				<Rows rows={rows} styleOf={(text, i) => insideQuote(text, i === 0)} />
			</div>
		</div>
	);
};

/** A code block or equation as a card of its lines, a database view block in words */
const FenceBlock: React.FC<{ rows: TDiffRow[] }> = (props) => {
	const { rows } = props;
	const isFenceLine = (row: TDiffRow, i: number): boolean =>
		row.kind === 'same' &&
		(i === 0 || i === rows.length - 1) &&
		/^\s*(```|~~~|\$\$)/.test(rowText(row));
	const text = rows.map(rowText).join('\n');
	// Context next to a change can hold only part of a block
	const isWhole = rows.length > 1 && /^```kioku-view/.test(text) && /\n\s*```\s*$/.test(text);
	if (isWhole && rows.every((r) => r.change == null)) {
		return <ViewWords block={text} />;
	}
	const lines = rows.map((row, i) => (isFenceLine(row, i) ? null : row));
	if (lines.every((row) => row == null)) {
		return null;
	}
	return (
		<div className="bg-secondary my-1 rounded-md px-3 py-2 font-mono text-[0.85em] leading-normal">
			{lines.map((row, i) =>
				row == null ? null : (
					// Lines have no identity beyond their position in this block
					// eslint-disable-next-line @eslint-react/no-array-index-key
					<div key={i} className="min-h-[1.5em]">
						<RowContent row={row} prefix={0} />
					</div>
				)
			)}
		</div>
	);
};

/**
 * A block's lines, each styled like the page shows it. `styleOf` reads a line inside a container, such as a
 * callout's; otherwise lines read as on the page, with a toggle's body under its summary.
 */
const Rows: React.FC<TRowsProps> = (props) => {
	const { rows, styleOf } = props;
	const styles = styleOf == null ? lineStyles(rows.map(rowText)) : null;
	return rows.map((row, i) => {
		const style = styleOf?.(rowText(row), i) ?? styles?.[i] ?? PLAIN;
		return (
			// Lines have no identity beyond their position in this block
			// eslint-disable-next-line @eslint-react/no-array-index-key
			<RowLine key={i} row={row} style={style} />
		);
	});
};

interface TRowsProps {
	rows: TDiffRow[];
	styleOf: ((text: string, index: number) => TLineStyle) | null;
}

const RowLine: React.FC<{ row: TDiffRow; style: TLineStyle }> = (props) => {
	const { row, style } = props;
	// An edit that touches a line's markup, such as its bullet or a callout's colour, shows the line as written
	const shown =
		row.kind !== 'edited' || keepsMarkup(row.words, style)
			? style
			: { ...PLAIN, isBlank: style.isBlank === true };
	return (
		<ProseLine style={shown}>
			<RowContent row={row} prefix={shown.prefix} suffix={shown.suffix} />
		</ProseLine>
	);
};

/** Whether an edited line's first and last words are unchanged and hold its markup */
function keepsMarkup(words: Change[], style: TLineStyle): boolean {
	const first = words[0];
	const last = words.at(-1);
	const isSame = (word: Change | undefined): word is Change =>
		word != null && !word.added && !word.removed;
	if (!isSame(first) || !isSame(last)) {
		return false;
	}
	return words.length === 1
		? first.value.length >= style.prefix + style.suffix
		: first.value.length >= style.prefix && last.value.length >= style.suffix;
}

/** A line's text without `prefix` and `suffix` characters of markup, marked as added, removed or edited */
const RowContent: React.FC<{ row: TDiffRow; prefix: number; suffix?: number }> = (props) => {
	const { row, prefix, suffix = 0 } = props;
	const cut = (text: string): string => text.slice(prefix, text.length - suffix);
	switch (row.kind) {
		case 'same':
			return withPageLinks(cut(row.text));
		case 'added':
			return <ins className={ADDED}>{withPageLinks(cut(row.text))}</ins>;
		case 'removed':
			return <del className={REMOVED}>{withPageLinks(cut(row.text))}</del>;
		case 'edited':
			return row.words.map((word, i) => {
				const start = i === 0 ? prefix : 0;
				const end = i === row.words.length - 1 ? word.value.length - suffix : word.value.length;
				const value = word.value.slice(start, end);
				return word.added ? (
					// Words have no identity beyond their order
					// eslint-disable-next-line @eslint-react/no-array-index-key
					<ins key={i} className={ADDED_WORDS}>
						{value}
					</ins>
				) : word.removed ? (
					// eslint-disable-next-line @eslint-react/no-array-index-key
					<del key={i} className={REMOVED}>
						{value}
					</del>
				) : (
					// eslint-disable-next-line @eslint-react/no-array-index-key
					<React.Fragment key={i}>{value}</React.Fragment>
				);
			});
		default:
			return null;
	}
};

// Like a suggestion in a shared document: new text highlighted, removed text struck through in the diff colour
const ADDED = 'bg-diff-add-block rounded-sm no-underline box-decoration-clone';
const ADDED_WORDS = 'bg-diff-add-emphasis rounded-sm no-underline box-decoration-clone';
const REMOVED = 'text-diff-del decoration-diff-del/70 line-through';

/** "N unchanged lines" on a hairline, like Capy's and the line diff's, showing the lines when clicked */
export const UnchangedLines: React.FC<{ lines: string[] }> = (props) => {
	const { lines } = props;
	const [isOpen, setIsOpen] = React.useState(false);
	if (isOpen) {
		const rows = lines.map((text): TDiffRow => ({ kind: 'same', text, change: null }));
		return <DiffBlocks blocks={blocksOf(rows)} />;
	}
	const count = lines.length;
	return (
		<button
			type="button"
			onClick={() => setIsOpen(true)}
			className="text-2xs text-muted-foreground-2 hover:text-foreground my-2 flex h-6 w-full items-center gap-2 transition-colors duration-100 select-none"
		>
			<span className="bg-border-1 h-px flex-1" />
			{count} unchanged {count === 1 ? 'line' : 'lines'}
			<span className="bg-border-1 h-px flex-1" />
		</button>
	);
};

const ProseLine: React.FC<{ style: TLineStyle; children: React.ReactNode }> = (props) => {
	const { style, children } = props;
	if (style.isHidden === true) {
		return null;
	}
	return (
		<div
			className={cn(
				// Blank lines between blocks are about as tall as the page's space between paragraphs
				style.isBlank === true ? 'h-[0.6em]' : 'min-h-[1.55em]',
				style.className
			)}
			style={style.indent > 0 ? { paddingLeft: style.indent * 8 } : undefined}
		>
			{style.marker != null ? (
				<span className="text-foreground mr-2.5 inline-block w-[1.5em] text-center">
					{style.marker}
				</span>
			) : null}
			{children}
		</div>
	);
};

interface TLineStyle {
	/** Markup at the start and end of the line that the page doesn't show */
	prefix: number;
	suffix: number;
	indent: number;
	marker: string | null;
	className?: string;
	isBlank?: boolean;
	/** Markup only, such as a toggle's closing tag */
	isHidden?: boolean;
}

const PLAIN: TLineStyle = { prefix: 0, suffix: 0, indent: 0, marker: null };

/** Lines up text with the text after a marker, such as a toggle's body under its summary */
const MARKER_INDENT = 'pl-[calc(1.5em+10px)]';

/**
 * A line inside a callout or quote: its `>` markup hidden, and a callout's `[!kind]` and `{…}` around its title,
 * which is bold. A callout without a title starts with its body, as on the page.
 */
function insideQuote(text: string, isTitle: boolean): TLineStyle {
	const callout = isTitle ? readCalloutLine(text) : null;
	if (callout != null) {
		const { prefix, suffix } = callout;
		const isUntitled = text.slice(prefix, text.length - suffix).trim() === '';
		return { ...PLAIN, prefix, suffix, isHidden: isUntitled, className: 'font-[560]' };
	}
	const quote = /^>\s?/.exec(text)?.[0].length ?? 0;
	const inner = lineStyle(text.slice(quote));
	return { ...inner, prefix: quote + inner.prefix };
}

/** Each line's style, with a toggle's body lined up under its summary as on the page */
function lineStyles(lines: string[]): TLineStyle[] {
	let isInToggle = false;
	return lines.map((line) => {
		const style = lineStyle(line);
		if (style.isHidden === true) {
			isInToggle = /^\s*<details/i.test(line);
		} else if (style.marker === '›') {
			isInToggle = true;
		} else if (isInToggle) {
			return { ...style, className: cn(style.className, MARKER_INDENT) };
		}
		return style;
	});
}

/** How the page shows a line of Markdown, see docs/workspace-format.md */
function lineStyle(line: string): TLineStyle {
	if (line.trim() === '') {
		return { ...PLAIN, isBlank: true };
	}
	// Headings can sit inside a list item, indented like its text
	const heading = /^(\s*)(#{1,6})\s+/.exec(line);
	if (heading != null) {
		const level = heading[2]?.length ?? 3;
		const size = level === 1 ? 'text-[1.875em]' : level === 2 ? 'text-[1.5em]' : 'text-[1.25em]';
		return {
			...PLAIN,
			prefix: heading[0].length,
			indent: heading[1]?.length ?? 0,
			className: cn('pt-2 pb-0.5 leading-[1.3] font-[560]', size)
		};
	}
	const task = /^(\s*)[-*+]\s+\[([ xX])\]\s?/.exec(line);
	if (task != null) {
		const marker = task[2] === ' ' ? '☐' : '☑';
		return { ...PLAIN, prefix: task[0].length, indent: task[1]?.length ?? 0, marker };
	}
	const bullet = /^(\s*)([-*+]|\d+\.)\s+/.exec(line);
	if (bullet != null) {
		const marker = bullet[2] != null && /\d/.test(bullet[2]) ? bullet[2] : '•';
		return { ...PLAIN, prefix: bullet[0].length, indent: bullet[1]?.length ?? 0, marker };
	}
	const callout = readCalloutLine(line);
	if (callout != null) {
		const { prefix, suffix, icon } = callout;
		return { ...PLAIN, prefix, suffix, marker: icon, className: 'font-[560]' };
	}
	const quote = /^>\s?/.exec(line);
	if (quote != null) {
		return { ...PLAIN, prefix: quote[0].length, className: MARKER_INDENT };
	}
	const summary = /^<details(?:\s[^>]*)?>\s*<summary>/i.exec(line);
	if (summary != null) {
		const close = /<\/summary>\s*$/i.exec(line);
		return { ...PLAIN, prefix: summary[0].length, suffix: close?.[0].length ?? 0, marker: '›' };
	}
	if (/^\s*<\/?details(?:\s[^>]*)?>\s*$/i.test(line)) {
		return { ...PLAIN, isHidden: true };
	}
	return PLAIN;
}

/**
 * Inline Markdown as the page shows it: `[[Page]]` and `[[Folder/Page|label]]` as their link text, `[text](url)`
 * links, **bold**, *italic* and `code`, without their markup
 */
function withPageLinks(text: string): React.ReactNode {
	const parts = text.split(INLINE);
	if (parts.length === 1) {
		return text;
	}
	// Parts have no identity beyond their order
	/* eslint-disable @eslint-react/no-array-index-key */
	return parts.map((part, i) => {
		const page = /^\[\[([^[\]|#]*)(?:#[^|\]]*)?(?:\|([^\]]+))?\]\]$/.exec(part);
		if (page != null) {
			return (
				<span key={i} className="decoration-border-3 underline underline-offset-3">
					{page[2] ?? page[1]?.split('/').at(-1)}
				</span>
			);
		}
		const link = /^\[([^\]\n]+)\]\([^)\n]+\)$/.exec(part);
		if (link != null) {
			return (
				<span key={i} className="decoration-border-3 underline underline-offset-3">
					{link[1]}
				</span>
			);
		}
		if (/^\*\*[^*\n]+\*\*$/.test(part)) {
			return (
				<strong key={i} className="font-semibold">
					{part.slice(2, -2)}
				</strong>
			);
		}
		if (/^`[^`\n]+`$/.test(part)) {
			return (
				<code key={i} className="bg-secondary rounded px-1 font-mono text-[0.9em]">
					{part.slice(1, -1)}
				</code>
			);
		}
		if (/^\*[^*\n]+\*$/.test(part)) {
			return <em key={i}>{part.slice(1, -1)}</em>;
		}
		return part;
	});
	/* eslint-enable @eslint-react/no-array-index-key */
}

// Page links, links, bold, code and italic, in the order they are tried
const INLINE =
	/(\[\[[^[\]\n]+?\]\]|\[[^\]\n]+\]\([^)\n]+\)|\*\*[^*\n]+?\*\*|`[^`\n]+`|(?<![*\w])\*[^*\s][^*\n]*?\*(?![*\w]))/g;
