import React from 'react';
import { PortalContainerContext, SettingRow, SettingsGroup } from '@/components';
import { cn } from '@/lib';

/**
 * One component on Settings › Components: its name, the one line it is for, then a card of rows. The page is built
 * from the product's own parts, `SettingsGroup` and `SettingRow`, so it looks as Settings do and has no demo kit of its
 * own to drift.
 */
export const Section: React.FC<TSectionProps> = (props) => {
	const { title, doc, props: signature, children } = props;
	return (
		<SettingsGroup title={title} description={doc}>
			{signature != null ? (
				<SettingRow
					label="Props"
					description={<code className="font-mono">{signature}</code>}
					isAligned
					isPath
				/>
			) : null}
			{children}
		</SettingsGroup>
	);
};

interface TSectionProps {
	title: string;
	/** What the component is for, in one line */
	doc?: string;
	/** The component's props in one line, its closed axes with their values, such as `size: small | regular` */
	props?: string;
	children: React.ReactNode;
}

/** A closed axis as it reads in a props line: its name and its values, `size: small | regular | large` */
export function axis(name: string, values: readonly string[]): string {
	return `${name}: ${values.join(' | ')}`;
}

/**
 * The same part in each of its states, side by side and named: at rest, under the pointer, pressed, with keyboard
 * focus, selected, marked while its context menu is open, and disabled. Hover, press and focus are pinned with
 * `data-pin`, which the library's variants match,
 * so each is the real part drawn with the classes of the live state; the live part beside them answers the pointer
 * and Tab.
 */
export const States: React.FC<TStatesProps> = (props) => {
	const { states = STATES, children } = props;
	return (
		<div className="flex flex-wrap items-end gap-x-4 gap-y-3">
			{states.map((state) => (
				<span key={state} className="flex flex-col items-start gap-1.5">
					{children(STATE_PROPS[state])}
					<span className="text-subtle text-xs">{state}</span>
				</span>
			))}
		</div>
	);
};

export type TState = 'rest' | 'hover' | 'pressed' | 'focus' | 'selected' | 'menu open' | 'disabled';

export interface TStateProps {
	'data-pin'?: 'hover' | 'active' | 'focus';
	'data-selected'?: '';
	/** The item a context menu belongs to, while the menu is open */
	'data-context-open'?: '';
	'disabled'?: boolean;
}

interface TStatesProps {
	/** The states the part has, every one by default */
	states?: readonly TState[];
	children: (state: TStateProps) => React.ReactNode;
}

/** The props that pin a part in `state` */
export function pinned(state: TState): TStateProps {
	return STATE_PROPS[state];
}

const STATES = ['rest', 'hover', 'pressed', 'focus', 'selected', 'disabled'] as const;

const STATE_PROPS: Record<TState, TStateProps> = {
	'rest': {},
	'hover': { 'data-pin': 'hover' },
	'pressed': { 'data-pin': 'active' },
	'focus': { 'data-pin': 'focus' },
	'selected': { 'data-selected': '' },
	'menu open': { 'data-context-open': '' },
	'disabled': { disabled: true }
};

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
			className="-m-1 grid max-w-full items-center gap-x-3 gap-y-2 overflow-x-auto p-1"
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
	{ label: 'Card', className: 'bg-base-100 border-separator' },
	{ label: 'Panel', className: 'bg-base-200 border-separator' },
	{ label: 'Window', className: 'bg-base-300 border-separator' },
	{ label: 'Overlay', className: 'bg-overlay border-separator shadow-overlay' }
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
			className="bg-base-200 text-base-content border-separator flex min-w-0 flex-col gap-10 rounded-(--radius-panel) border-[0.5px] p-6"
		>
			<PortalContainerContext value={element}>{children}</PortalContainerContext>
		</div>
	);
};
