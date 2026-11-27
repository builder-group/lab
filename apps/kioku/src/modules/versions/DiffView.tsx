import { diffLines, diffWordsWithSpace, type Change } from 'diff';
import React from 'react';
import { cn } from '@/lib';

/** Shows what changed between two texts, word by word inside edited lines */
export const DiffView: React.FC<TDiffViewProps> = (props) => {
	const { before, after, className } = props;
	const blocks = React.useMemo(() => toBlocks(before ?? '', after ?? ''), [before, after]);

	if (before === after) {
		return <p className="text-muted-2 px-3 py-2 text-xs">No differences</p>;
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
			return <ProseLines text={block.text} className="text-muted-1 px-3" />;
		case 'skip':
			return (
				<div className="text-2xs text-muted-2 px-3 py-0.5 select-none">
					{block.lines} unchanged lines
				</div>
			);
		case 'added':
			return (
				<ProseLines
					text={block.text}
					className="border-diff-add-fg bg-diff-add text-fg border-l-2 px-3"
				/>
			);
		case 'removed':
			return (
				<ProseLines
					text={block.text}
					className="border-diff-del-fg bg-diff-del text-muted-1 decoration-diff-del-fg/50 border-l-2 px-3 line-through"
				/>
			);
		case 'edited':
			return (
				<div className="border-attention bg-attention-tint/50 text-fg border-l-2 px-3">
					{block.parts.map((part, i) => (
						<span
							// eslint-disable-next-line @eslint-react/no-array-index-key
							key={i}
							className={cn(
								part.added && 'bg-diff-add text-diff-add-fg rounded-[2px]',
								part.removed && 'bg-diff-del text-diff-del-fg rounded-[2px] line-through'
							)}
						>
							{part.value}
						</span>
					))}
				</div>
			);
	}
};

/** Renders Markdown lines roughly as they look on the page: headings, bullets and checkboxes without their markup */
export const ProseLines: React.FC<{ text: string; className: string }> = (props) => {
	const { text, className } = props;
	return (
		<div className={className}>
			{text.split('\n').map((line, i) => (
				// Lines have no identity beyond their position in this block
				// eslint-disable-next-line @eslint-react/no-array-index-key
				<ProseLine key={i} line={line} />
			))}
		</div>
	);
};

const ProseLine: React.FC<{ line: string }> = (props) => {
	const { line } = props;
	const heading = /^(#{1,6})\s+(.*)$/.exec(line);
	if (heading != null) {
		const size =
			heading[1]?.length === 1 ? 'text-[1.35em]' : heading[1]?.length === 2 ? 'text-[1.15em]' : '';
		return <div className={cn('pt-1 font-semibold', size)}>{heading[2]}</div>;
	}
	const task = /^(\s*)[-*+]\s+\[([ xX])\]\s?(.*)$/.exec(line);
	if (task != null) {
		return (
			<div style={{ paddingLeft: (task[1]?.length ?? 0) * 8 }}>
				<span className="text-muted-2 mr-1.5 inline-block w-3.5">
					{task[2] === ' ' ? '☐' : '☑'}
				</span>
				{task[3]}
			</div>
		);
	}
	const bullet = /^(\s*)([-*+]|\d+\.)\s+(.*)$/.exec(line);
	if (bullet != null) {
		const marker = bullet[2] != null && /\d/.test(bullet[2]) ? bullet[2] : '•';
		return (
			<div style={{ paddingLeft: (bullet[1]?.length ?? 0) * 8 }}>
				<span className="text-muted-2 mr-1.5 inline-block w-3.5">{marker}</span>
				{bullet[3]}
			</div>
		);
	}
	return <div className="min-h-[1.55em]">{line}</div>;
};

type TBlock =
	| { kind: 'same' | 'added' | 'removed'; text: string }
	| { kind: 'skip'; lines: number }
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
				blocks.push({
					kind: 'edited',
					parts: diffWordsWithSpace(removed[line] ?? '', added[line] ?? '')
				});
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
	blocks.push({ kind: 'skip', lines: lines.length - keepStart - keepEnd });
	if (keepEnd > 0) {
		blocks.push({ kind: 'same', text: lines.slice(-keepEnd).join('\n') });
	}
	return blocks;
}

function trimEnd(text: string): string {
	return text.endsWith('\n') ? text.slice(0, -1) : text;
}
