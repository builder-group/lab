import React from 'react';
import { cn } from '../lib';

/**
 * Picks one of a few options that read best by their icon, as tiles three to a row unless `className` lays them
 * otherwise, as Notion's View settings › Layout shows its layouts: an icon above a short label, the chosen tile edged
 * and labeled in primary. Its tiles are radios, so the arrows move the choice among them and Tab leaves the group:
 * ← and → to the tile before and after, ↑ and ↓ to the tile above and below by the grid's columns as laid out, and
 * along the row as ← and → when the tiles fit one row.
 */
export const ChoiceTiles = <GValue extends string>(
	props: TChoiceTilesProps<GValue>
): React.ReactElement => {
	const { label, value, options, onValueChange, className } = props;
	const tilesRef = React.useRef<(HTMLButtonElement | null)[]>([]);
	const at = options.findIndex((option) => option.value === value);

	const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
		const step = arrowStep(event.key, columnCount(event.currentTarget), options.length);
		if (step == null || options.length === 0) {
			return;
		}
		event.preventDefault();
		const next = (Math.max(at, 0) + step + options.length) % options.length;
		const option = options[next];
		if (option != null) {
			onValueChange(option.value);
			tilesRef.current[next]?.focus();
		}
	};

	return (
		<div
			role="radiogroup"
			aria-label={label}
			onKeyDown={onKeyDown}
			className={cn('grid grid-cols-3 gap-1.5', className)}
		>
			{options.map((option, index) => {
				const isChecked = option.value === value;
				return (
					<button
						key={option.value}
						ref={(element) => {
							tilesRef.current[index] = element;
						}}
						type="button"
						role="radio"
						aria-checked={isChecked}
						tabIndex={isChecked || (at === -1 && index === 0) ? 0 : -1}
						onClick={() => onValueChange(option.value)}
						className={cn(
							'focus-visible:outline-ring text-muted hover:bg-fill-hover active:bg-fill-pressed flex h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-(--radius-card) border-[0.5px] px-1 text-xs transition-colors duration-100 outline-none select-none [&_svg]:size-(--icon-base) [&_svg]:shrink-0',
							isChecked
								? 'border-primary text-primary-ink shadow-[inset_0_0_0_1px_var(--primary)]'
								: 'border-separator'
						)}
					>
						{option.icon}
						<span className="max-w-full truncate">{option.label}</span>
					</button>
				);
			})}
		</div>
	);
};

export interface TChoiceTilesProps<GValue extends string> {
	/** What the group picks, read by screen readers, such as "Layout" */
	label: string;
	value: GValue;
	options: readonly TChoiceTile<GValue>[];
	onValueChange: (value: GValue) => void;
	className?: string;
}

export interface TChoiceTile<GValue extends string> {
	value: GValue;
	label: string;
	icon: React.ReactNode;
}

/** How far an arrow moves the choice round the tiles: a tile for ← and →, a row of `columns` for ↑ and ↓ */
function arrowStep(key: string, columns: number, count: number): number | null {
	const row = columns < count ? columns : 1;
	switch (key) {
		case 'ArrowRight':
			return 1;
		case 'ArrowLeft':
			return -1;
		case 'ArrowDown':
			return row;
		case 'ArrowUp':
			return -row;
		default:
			return null;
	}
}

/** The columns `grid` lays its tiles in, as the layout resolved them, whatever class set them */
function columnCount(grid: HTMLElement): number {
	const tracks = getComputedStyle(grid)
		.gridTemplateColumns.split(' ')
		.filter((track) => track !== '');
	return Math.max(1, tracks.length);
}
