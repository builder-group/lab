import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { cn } from '@/lib';
import { $lastColor } from '../state/last-color';
import { COLORS, type TColor, type TColorAttrs } from './colors';

/** A row of Notion's Color menu: a text color or a background */
export interface TColorRow {
	key: 'color' | 'background';
	color: TColor;
	label: string;
}

/** Notion's Color menu: the text colors, then the backgrounds, each starting with Default */
export const COLOR_ROWS: readonly TColorRow[] = (['color', 'background'] as const).flatMap((key) =>
	COLORS.map((color) => ({
		key,
		color,
		label: `${color[0]?.toUpperCase()}${color.slice(1)} ${key === 'color' ? 'text' : 'background'}`
	}))
);

/** The row of the color picked last on this device, Notion's "Last used", or `null` before any */
export function useLastColorRow(): TColorRow | null {
	const last = useFeatureState($lastColor);
	return last != null
		? (COLOR_ROWS.find((row) => row.key === last.key && row.color === last.color) ?? null)
		: null;
}

export const COLOR_SECTIONS: Record<TColorRow['key'], string> = {
	color: 'Text color',
	background: 'Background color'
};

/** Whether a row is the color something has now; one with neither has Default text */
export function isCurrentColor(row: TColorRow, attrs: Partial<TColorAttrs> | null): boolean {
	const color = attrs?.color ?? null;
	const background = attrs?.background ?? null;
	if (row.color === 'default') {
		return row.key === 'color' && color == null && background == null;
	}
	return (row.key === 'color' ? color : background) === row.color;
}

/** Notion's swatch: an "A" in the text color, or on the background, in a small rounded square */
export const ColorSwatch: React.FC<{ row: TColorRow; className?: string }> = (props) => {
	const { row, className } = props;
	const isDefault = row.color === 'default';
	return (
		<span
			aria-hidden
			// A value of its row, so it keeps its colors on a highlighted row's blue, on the menu's surface
			data-row-value=""
			style={{
				color: row.key === 'color' && !isDefault ? `var(--content-${row.color})` : undefined,
				background:
					row.key === 'background' && !isDefault ? `var(--content-${row.color}-bg)` : undefined
			}}
			className={cn(
				'border-separator flex size-5 shrink-0 items-center justify-center rounded-(--radius-handle) border-[0.5px] bg-(--row-value-surface,transparent) text-sm font-medium',
				className
			)}
		>
			A
		</span>
	);
};
