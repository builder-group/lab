import React from 'react';
import { Card, PortalContainerContext, SettingRow } from '@/components';
import { cn } from '@/lib';

/**
 * One component on Settings › Components: its name, the one line it is for, then a card of rows. The page is built
 * from the product's own parts, `Card variant="rows"` and `SettingRow`, so it looks as Settings do and has no demo kit
 * of its own to drift.
 */
export const Section: React.FC<TSectionProps> = (props) => {
	const { title, doc, children } = props;
	return (
		<section aria-label={title} className="flex flex-col gap-3">
			<header className="flex flex-col gap-0.5">
				<h3 className="text-base-content text-base font-medium">{title}</h3>
				{doc != null ? <p className="text-subtle text-sm text-pretty">{doc}</p> : null}
			</header>
			<Card variant="rows" className="@container">
				{children}
			</Card>
		</section>
	);
};

interface TSectionProps {
	title: string;
	/** What the component is for, in one line */
	doc?: string;
	children: React.ReactNode;
}

/**
 * A row of examples: a label, the rule they follow in one line, which is what makes the page the rulebook, and the
 * examples, after a fixed column so every row's examples start in one line. `isWide` puts them below, for a matrix
 * or a list.
 */
export const Row: React.FC<TRowProps> = (props) => {
	const { label, rule, isWide = false, children } = props;
	return (
		<SettingRow label={label} description={rule} isAligned isStacked={isWide}>
			{children}
		</SettingRow>
	);
};

interface TRowProps {
	label: string;
	rule: string;
	isWide?: boolean;
	children: React.ReactNode;
}

/**
 * Two closed axes against each other, such as a button's variants by intent, each cell from `cell`. Only for axes a
 * component exports, so a new value shows here without a page edit.
 */
export const Matrix = <GRow extends string, GColumn extends string>(
	props: TMatrixProps<GRow, GColumn>
): React.ReactElement => {
	const { rows, columns, cell } = props;
	return (
		<div
			role="table"
			className="grid max-w-full items-center gap-x-3 gap-y-2 overflow-x-auto"
			style={{ gridTemplateColumns: `auto repeat(${columns.length}, max-content)` }}
		>
			<span role="row" className="contents">
				<span />
				{columns.map((column) => (
					<span key={column} role="columnheader" className="text-subtle text-xs">
						{column}
					</span>
				))}
			</span>
			{rows.map((row) => (
				<span key={row} role="row" className="contents">
					<span role="rowheader" className="text-subtle pr-2 text-xs">
						{row}
					</span>
					{columns.map((column) => (
						<span key={column} role="cell" className="flex items-center">
							{cell(row, column)}
						</span>
					))}
				</span>
			))}
		</div>
	);
};

interface TMatrixProps<GRow extends string, GColumn extends string> {
	rows: readonly GRow[];
	columns: readonly GColumn[];
	cell: (row: GRow, column: GColumn) => React.ReactNode;
}

/**
 * The same examples on each surface they ship on: a card on the page, the page's panel, the window behind it and a
 * menu's overlay, so a hover or a hairline that disappears on one shows
 */
export const SurfaceStrip: React.FC<{ children: React.ReactNode }> = (props) => {
	const { children } = props;
	return (
		<div className="flex w-full flex-col gap-2">
			{SURFACES.map((surface) => (
				<div
					key={surface.label}
					className={cn(
						'flex flex-wrap items-center gap-3 rounded-(--radius-card) border-[0.5px] px-3 py-2.5',
						surface.className
					)}
				>
					<span className="text-subtle w-16 shrink-0 text-xs">{surface.label}</span>
					{children}
				</div>
			))}
		</div>
	);
};

const SURFACES = [
	{ label: 'Card', className: 'bg-base-100 border-base-content/8' },
	{ label: 'Panel', className: 'bg-base-200 border-base-content/8' },
	{ label: 'Window', className: 'bg-base-300 border-base-content/8' },
	{ label: 'Overlay', className: 'bg-overlay border-base-content/11 shadow-overlay' }
] as const;

/**
 * A popup pinned open in place, such as a menu with every kind of row: it mounts inside this box rather than the
 * window, and the box is inert, so the pinned popup never takes focus or the keys from the page around it, and two
 * pinned in both themes never pass focus back and forth
 */
export const Pinned: React.FC<{ className?: string; children: React.ReactNode }> = (props) => {
	const { className, children } = props;
	const [element, setElement] = React.useState<HTMLDivElement | null>(null);
	return (
		<div ref={setElement} inert className={cn('relative', className)}>
			<PortalContainerContext value={element}>{children}</PortalContainerContext>
		</div>
	);
};

/** Which theme the page shows its examples in: one, or both side by side */
export type TThemeShown = 'light' | 'dark' | 'both';

/**
 * The examples in the theme `shown`, whatever the app's theme is, or in both side by side. Each half is a theme
 * preview, `data-theme-preview`, which gives its inside the theme's roles, and popups opened inside it mount inside it,
 * so a menu takes its half's colors.
 */
export const ThemeIslands: React.FC<{ shown: TThemeShown; children: React.ReactNode }> = (
	props
) => {
	const { shown, children } = props;
	const themes = shown === 'both' ? (['light', 'dark'] as const) : [shown];
	return (
		<div className={cn('grid gap-4', shown === 'both' && 'grid-cols-2')}>
			{themes.map((theme) => (
				<ThemeIsland key={theme} theme={theme}>
					{children}
				</ThemeIsland>
			))}
		</div>
	);
};

const ThemeIsland: React.FC<{ theme: 'light' | 'dark'; children: React.ReactNode }> = (props) => {
	const { theme, children } = props;
	const [element, setElement] = React.useState<HTMLDivElement | null>(null);
	return (
		<div
			ref={setElement}
			data-theme-preview={theme}
			aria-label={theme === 'light' ? 'Light' : 'Dark'}
			role="region"
			className="bg-base-200 text-base-content border-base-content/8 flex min-w-0 flex-col gap-10 rounded-(--radius-panel) border-[0.5px] p-6"
		>
			<PortalContainerContext value={element}>{children}</PortalContainerContext>
		</div>
	);
};
