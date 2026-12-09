import React from 'react';
import { Button, ChevronsUpDownIcon, EmptyState } from '@/components';
import { cn } from '@/lib';
import { useSplitTexts } from '../use-review-data';
import { rowsOf, type TDiffRow } from './diff-rows';
import { changeCount, type TPart } from './parts';

/** Shows what changed between two texts, such as a view's YAML, as `TextDiff` does */
export const DiffView: React.FC<TDiffViewProps> = (props) => {
	const { before, after, className } = props;
	const parts = useSplitTexts(before ?? '', after ?? '');
	return parts == null ? null : <TextDiff parts={parts} className={className} />;
};

interface TDiffViewProps {
	before: string | null;
	after: string | null;
	className?: string;
}

/**
 * A change in text that isn't a page, such as YAML, as plain lines: added text highlighted and removed text struck
 * through in the diff colors, word by word inside an edited line, and long unchanged stretches collapsed
 */
export const TextDiff: React.FC<{ parts: TPart[]; className?: string }> = (props) => {
	const { parts, className } = props;
	const rows = React.useMemo(() => rowsOf(parts, false, true), [parts]);
	if (changeCount(parts) === 0) {
		return <EmptyState variant="list" title="No differences" />;
	}
	return (
		<div
			className={cn(
				'text-code-block font-mono leading-[1.55] break-words whitespace-pre-wrap',
				className
			)}
		>
			<Rows rows={rows} />
		</div>
	);
};

const Rows: React.FC<{ rows: TDiffRow[] }> = (props) => {
	const { rows } = props;
	return rows.map((row, i) =>
		row.kind === 'skip' ? (
			// Rows have no identity beyond their order
			// eslint-disable-next-line @eslint-react/no-array-index-key
			<UnchangedLines key={i} lines={row.lines} />
		) : (
			// eslint-disable-next-line @eslint-react/no-array-index-key
			<div key={i} className={DIFF_LINE}>
				<RowContent row={row} />
			</div>
		)
	);
};

/** A line marked as added, removed or edited */
const RowContent: React.FC<{ row: TDiffRow }> = (props) => {
	const { row } = props;
	switch (row.kind) {
		case 'same':
			return row.text;
		case 'added':
			return <ins className={ADDED}>{row.text}</ins>;
		case 'removed':
			return <del className={REMOVED}>{row.text}</del>;
		case 'edited':
			return row.words.map((word, i) =>
				word.added ? (
					// Words have no identity beyond their order
					// eslint-disable-next-line @eslint-react/no-array-index-key
					<ins key={i} className={ADDED_WORDS}>
						{word.value}
					</ins>
				) : word.removed ? (
					// eslint-disable-next-line @eslint-react/no-array-index-key
					<del key={i} className={REMOVED}>
						{word.value}
					</del>
				) : (
					// eslint-disable-next-line @eslint-react/no-array-index-key
					<React.Fragment key={i}>{word.value}</React.Fragment>
				)
			);
		default:
			return null;
	}
};

// Like a suggestion in a shared document: new text highlighted, removed text struck through in the diff color
const ADDED =
	'bg-success/12 dark:bg-success/16 rounded-(--radius-inline) no-underline box-decoration-clone';
const ADDED_WORDS =
	'bg-success/20 dark:bg-success/32 rounded-(--radius-inline) no-underline box-decoration-clone';
const REMOVED = 'text-error-ink decoration-error-ink/70 line-through';

// size: one line of the diff's text at the content's line height, so an empty line keeps its place
const DIFF_LINE = 'min-h-[1.55em]';

/**
 * "N unchanged lines" on a hairline, like the line diff's: one button the width of the row, which
 * highlights whole on hover and shows the lines when clicked
 */
const UnchangedLines: React.FC<{ lines: string[] }> = (props) => {
	const { lines } = props;
	const [isOpen, setIsOpen] = React.useState(false);
	if (isOpen) {
		return lines.map((text, i) => (
			// Lines have no identity beyond their order
			// eslint-disable-next-line @eslint-react/no-array-index-key
			<div key={i} className={DIFF_LINE}>
				{text}
			</div>
		));
	}
	const count = lines.length;
	return (
		<Button
			variant="bare"
			size="auto"
			onClick={() => setIsOpen(true)}
			// The fold over unchanged lines, a low bar as GitHub's, a control high, so it doesn't push the diff apart
			className="group/fold text-subtle hover:bg-fill-hover focus-visible:outline-ring-inset my-1 flex h-(--control-h) w-full gap-2 px-2 font-sans text-xs"
		>
			<ChevronsUpDownIcon className="text-faint group-hover/fold:text-base-content size-(--icon-xs) shrink-0" />
			<span className="bg-separator h-px flex-1" />
			{count} unchanged {count === 1 ? 'line' : 'lines'}
			<span className="bg-separator h-px flex-1" />
		</Button>
	);
};
