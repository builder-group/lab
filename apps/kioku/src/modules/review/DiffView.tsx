import { diffLines, diffWordsWithSpace, type Change } from 'diff';
import React from 'react';
import { cn } from '@/lib';
import { CALLOUT_ICONS } from '../blocks';

/** Shows what changed between two texts, word by word inside edited lines */
export const DiffView: React.FC<TDiffViewProps> = (props) => {
	const { before, after, className } = props;
	const blocks = React.useMemo(() => toBlocks(before ?? '', after ?? ''), [before, after]);

	if (before === after) {
		return <p className="text-muted-foreground-2 px-3 py-2 text-xs">No differences</p>;
	}
	return (
		<div className={cn('text-[13px] leading-[1.55] break-words whitespace-pre-wrap', className)}>
			{blocks.map((block, i) => (
				// Blocks are derived from the two texts and have no identity beyond their order
				// eslint-disable-next-line @eslint-react/no-array-index-key
				<DiffBlock key={i} block={block} />
			))}
		</div>
	);
};

interface TDiffViewProps {
	before: string | null;
	after: string | null;
	className?: string;
}

const DiffBlock: React.FC<{ block: TBlock }> = (props) => {
	const { block } = props;
	switch (block.kind) {
		case 'same':
			return <ProseLines text={block.text} className="text-foreground" />;
		case 'skip':
			return <UnchangedLines text={block.text} />;
		case 'added':
			return <ProseLines text={block.text} className={cn(BLOCK, 'bg-diff-add-block')} />;
		case 'removed':
			return (
				<ProseLines
					text={block.text}
					className={cn(BLOCK, 'bg-diff-del-block text-muted-foreground-1')}
				/>
			);
		case 'edited':
			return <EditedLine parts={block.parts} />;
	}
};

// Capy's rendered diff: whole added or removed blocks on a light wash, changed words on a stronger one
const BLOCK = 'text-foreground -mx-1.5 rounded-sm px-1.5';

/**
 * "N unchanged lines" on a hairline, like Capy's, showing the lines when clicked. In a page's review, the lines
 * next to a change show beside it, see `UnchangedText`.
 */
export const UnchangedLines: React.FC<{ text: string }> = (props) => {
	const { text } = props;
	const [isOpen, setIsOpen] = React.useState(false);
	if (isOpen) {
		return <ProseLines text={text} className="text-foreground" />;
	}
	const count = text.split('\n').length;
	return (
		<button
			type="button"
			onClick={() => setIsOpen(true)}
			className="group/skip text-2xs text-muted-foreground-2 hover:text-foreground my-2 flex h-6 w-full items-center gap-2 transition-colors duration-100 select-none"
		>
			<span className="bg-border-1 h-px flex-1" />
			{count} unchanged {count === 1 ? 'line' : 'lines'}
			<span className="bg-border-1 h-px flex-1" />
		</button>
	);
};

/** A line changed word by word. Its markup, such as a bullet, shows like the page when the edit leaves it alone. */
const EditedLine: React.FC<{ parts: Change[] }> = (props) => {
	const { parts } = props;
	const first = parts[0];
	const style = first != null && !first.added && !first.removed ? lineStyle(first.value) : PLAIN;
	const shown =
		first != null && style.prefix > 0
			? [{ ...first, value: first.value.slice(style.prefix) }, ...parts.slice(1)]
			: parts;
	return (
		<div className="text-foreground">
			<ProseLine style={{ ...style, suffix: 0, isBlank: false, isHidden: false }}>
				{shown.map((part, i) => (
					<span
						// Parts have no identity beyond their order
						// eslint-disable-next-line @eslint-react/no-array-index-key
						key={i}
						className={cn(
							part.added && 'bg-diff-add-emphasis rounded-sm',
							part.removed && 'bg-diff-del-emphasis decoration-diff-del/50 rounded-sm line-through'
						)}
					>
						{part.value}
					</span>
				))}
			</ProseLine>
		</div>
	);
};

/**
 * Renders Markdown lines roughly as they look on the page: headings, bullets, checkboxes, callouts, toggles and
 * page links without their markup
 */
export const ProseLines: React.FC<{ text: string; className: string }> = (props) => {
	const { text, className } = props;
	const lines = text.split('\n');
	const styles = lineStyles(lines);
	return (
		<div className={className}>
			{lines.map((line, i) => {
				const style = styles[i] ?? PLAIN;
				return (
					// Lines have no identity beyond their position in this block
					// eslint-disable-next-line @eslint-react/no-array-index-key
					<ProseLine key={i} style={style}>
						{withPageLinks(line.slice(style.prefix, line.length - style.suffix))}
					</ProseLine>
				);
			})}
		</div>
	);
};

/**
 * Unchanged text between changes: whole when short, otherwise the lines next to the changes with the rest
 * collapsed into "N unchanged lines", like a diff's context
 */
export const UnchangedText: React.FC<TUnchangedTextProps> = (props) => {
	const { text, isFirst, isLast } = props;
	return contextBlocks(text, isFirst, isLast).map((block, i) =>
		block.kind === 'skip' ? (
			// Blocks have no identity beyond their order
			// eslint-disable-next-line @eslint-react/no-array-index-key
			<UnchangedLines key={i} text={block.text} />
		) : block.kind === 'same' ? (
			// eslint-disable-next-line @eslint-react/no-array-index-key
			<ProseLines key={i} text={block.text} className="text-foreground" />
		) : null
	);
};

interface TUnchangedTextProps {
	text: string;
	/** Nothing comes before it, so it needs no lines at its start */
	isFirst: boolean;
	isLast: boolean;
}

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
				<span className="text-muted-foreground-2 mr-1.5 inline-block w-[1.25em] text-center">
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

/** Lines up text with the text after a marker, such as a callout's body under its title */
const MARKER_INDENT = 'pl-[calc(1.25em+6px)]';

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
		const size = level === 1 ? 'text-[1.35em]' : level === 2 ? 'text-[1.15em]' : '';
		return {
			...PLAIN,
			prefix: heading[0].length,
			indent: heading[1]?.length ?? 0,
			className: cn('pt-1 font-semibold', size)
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
	const callout = /^>\s?\[!([A-Za-z][\w-]*)\][+-]?[ \t]*/.exec(line);
	if (callout != null) {
		const kind = callout[1]?.toLowerCase() ?? '';
		const marker = CALLOUT_ICONS[kind] ?? CALLOUT_ICONS['note'] ?? null;
		return { ...PLAIN, prefix: callout[0].length, marker, className: 'font-semibold' };
	}
	const quote = /^>\s?/.exec(line);
	if (quote != null) {
		// A callout's body lines up under its title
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

type TBlock =
	| { kind: 'same' | 'added' | 'removed' | 'skip'; text: string }
	| { kind: 'edited'; parts: Change[] };

const CONTEXT = 2;

function toBlocks(before: string, after: string): TBlock[] {
	const changes = diffLines(before, after);
	const blocks: TBlock[] = [];
	for (let i = 0; i < changes.length; i++) {
		const change = changes[i];
		if (change == null) {
			continue;
		}
		const next = changes[i + 1];
		// A removal right before an addition is an edit. Lines pair up and show word by word; lines only one
		// side has show as added or removed, so new bullets and headings still render like the page.
		if (change.removed && next?.added === true) {
			const removed = trimEnd(change.value).split('\n');
			const added = trimEnd(next.value).split('\n');
			const paired = Math.min(removed.length, added.length);
			for (let line = 0; line < paired; line++) {
				const old = removed[line] ?? '';
				const next = added[line] ?? '';
				const parts = diffWordsWithSpace(old, next);
				// A line rewritten through reads better as the old line and the new one than as mixed words
				if (isMostlyKept(parts, old, next)) {
					blocks.push({ kind: 'edited', parts });
				} else {
					blocks.push({ kind: 'removed', text: old }, { kind: 'added', text: next });
				}
			}
			if (removed.length > paired) {
				blocks.push({ kind: 'removed', text: removed.slice(paired).join('\n') });
			}
			if (added.length > paired) {
				blocks.push({ kind: 'added', text: added.slice(paired).join('\n') });
			}
			i++;
			continue;
		}
		if (change.added || change.removed) {
			blocks.push({ kind: change.added ? 'added' : 'removed', text: trimEnd(change.value) });
			continue;
		}
		blocks.push(...contextBlocks(change.value, i === 0, i === changes.length - 1));
	}
	return blocks;
}

/** Whether at least about half of the longer line stays, so marking words inside it helps */
function isMostlyKept(parts: Change[], before: string, after: string): boolean {
	const kept = parts
		.filter((p) => !p.added && !p.removed)
		.reduce((sum, p) => sum + p.value.trim().length, 0);
	return kept >= Math.max(before.trim().length, after.trim().length) * 0.45;
}

function contextBlocks(text: string, isFirst: boolean, isLast: boolean): TBlock[] {
	const lines = trimEnd(text).split('\n');
	const keepStart = isFirst ? 0 : CONTEXT;
	const keepEnd = isLast ? 0 : CONTEXT;
	if (lines.length <= keepStart + keepEnd + 1) {
		return [{ kind: 'same', text: lines.join('\n') }];
	}
	const blocks: TBlock[] = [];
	if (keepStart > 0) {
		blocks.push({ kind: 'same', text: lines.slice(0, keepStart).join('\n') });
	}
	blocks.push({ kind: 'skip', text: lines.slice(keepStart, lines.length - keepEnd).join('\n') });
	if (keepEnd > 0) {
		blocks.push({ kind: 'same', text: lines.slice(-keepEnd).join('\n') });
	}
	return blocks;
}

function trimEnd(text: string): string {
	return text.endsWith('\n') ? text.slice(0, -1) : text;
}
