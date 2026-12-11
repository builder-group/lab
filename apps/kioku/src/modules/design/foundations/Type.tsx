import React from 'react';
import * as library from '@/components';
import { InputGroup, SearchIcon, SegmentedControl, Tooltip, type TIcon } from '@/components';
import { foldText } from '@/components';
import { Row, Section } from '../kit/Section';
import { shortName, useTokens } from '../kit/tokens';

/** The two type scales, the app's and the page's, and every icon the library exports at the icon sizes */
export const TypeFoundations: React.FC = () => {
	const [element, setElement] = React.useState<HTMLDivElement | null>(null);
	const appScale = useTokens(element, '--text-').filter(
		(token) => isSize(token) && !token.name.includes('--', 2)
	);
	const pageScale = useTokens(element, '--content-').filter(isSize);
	return (
		<div ref={setElement} className="contents">
			<Section
				title="Type"
				doc="The system font, SF Pro on a Mac, for everything, and the system's monospace for code. The chrome reads macOS's text styles in the --text-* scale, with no tracking, and page content the --content-* sizes, each a ratio of one body size, --content-body-base."
			>
				<Row
					label="App scale"
					rule="macOS's text styles: 13/16 is the app's text, 11/14 for secondary text, small headings and tooltips; larger only for titles"
					isWide
				>
					<TypeList tokens={appScale} prefix="--text-" />
				</Row>
				<Row
					label="Page scale"
					rule="Notion's sizes, which the editor, review and properties read; never used for chrome"
					isWide
				>
					<TypeList tokens={pageScale} prefix="--content-" />
				</Row>
			</Section>
			<IconGrid />
		</div>
	);
};

const TypeList: React.FC<{ tokens: { name: string; value: string }[]; prefix: string }> = (
	props
) => {
	const { tokens, prefix } = props;
	const sorted = tokens.toSorted((a, b) => pixels(a.value) - pixels(b.value));
	return (
		<div className="flex w-full flex-col gap-1.5">
			{sorted.map((token) => (
				<div key={token.name} className="flex items-baseline gap-4">
					<span className="text-subtle w-28 shrink-0 text-xs">
						{shortName(token, prefix)} · {token.value}
					</span>
					{/* A line as tall as its size, so a large sample isn't cut through its glyphs, and wrapping, so a
					specimen always shows its whole sample */}
					<span
						className="text-base-content min-w-0 leading-[1.3] text-pretty"
						style={{ fontSize: `var(${token.name})` }}
					>
						Notes in plain files you own
					</span>
				</div>
			))}
		</div>
	);
};

/** A size token rather than a color or a line height, such as `--text-sm` or `--content-h1` */
function isSize(token: { name: string; value: string }): boolean {
	return (
		/^\d+(\.\d+)?(px|rem)$/.test(token.value) && !/line|lead|row|room|name|radius/.test(token.name)
	);
}

/** A size's pixels, a rem at the window's 16px */
function pixels(value: string): number {
	return Number.parseFloat(value) * (value.endsWith('rem') ? 16 : 1);
}

/**
 * Every icon the library exports, Lucide's and Kioku's own, found by name. The library is the one icon module, see
 * docs/decisions/icons.md, so this grid is every icon the app can show.
 */
const IconGrid: React.FC = () => {
	const [query, setQuery] = React.useState('');
	const [size, setSize] = React.useState<TIconSize>('base');
	const needle = foldText(query.trim());
	const shown = ICONS.filter(([name]) => needle === '' || foldText(name).includes(needle));
	return (
		<Section
			title="Icons"
			doc="Lucide's on its 24px grid, and Kioku's own drawn on it, from components/display/icons only"
		>
			<Row
				label="Sizes"
				rule="12px for marks only, 14px in controls, 16px in menu and list rows, 18px in the sidebar and top bars, 20px for a whole thing; the stroke follows the size, SF Regular's weight at each"
			>
				<SegmentedControl<TIconSize>
					value={size}
					onValueChange={setSize}
					options={ICON_SIZES.map((value) => ({ value, label: value }))}
				/>
				<InputGroup
					icon={<SearchIcon />}
					value={query}
					onChange={(e) => setQuery(e.target.value)}
					placeholder={`Search ${String(ICONS.length)} icons`}
					aria-label="Search icons"
					className="w-56"
				/>
			</Row>
			<div className="grid grid-cols-[repeat(auto-fill,minmax(2.5rem,1fr))] gap-1 p-3">
				{shown.map(([name, Icon]) => (
					<Tooltip key={name} content={name}>
						<span
							tabIndex={0}
							aria-label={name}
							className="text-muted hover:bg-fill-hover hover:text-base-content focus-visible:outline-ring-inset flex size-10 items-center justify-center rounded outline-none"
						>
							<Icon
								style={{
									width: `var(--icon-${size})`,
									height: `var(--icon-${size})`,
									['--icon-stroke' as string]: `var(--icon-stroke-${ICON_STROKES[size]})`
								}}
							/>
						</span>
					</Tooltip>
				))}
				{!shown.length ? (
					<p className="text-subtle col-span-full px-2 py-1.5 text-sm">No results</p>
				) : null}
			</div>
		</Section>
	);
};

const ICON_SIZES = ['xs', 'sm', 'base', 'lg', 'xl'] as const;
type TIconSize = (typeof ICON_SIZES)[number];

// Each size's stroke, see `--icon-stroke` in the library's tokens
const ICON_STROKES = {
	xs: 'control',
	sm: 'control',
	base: 'row',
	lg: 'row',
	xl: 'large'
} as const satisfies Record<TIconSize, string>;

/** Every icon the library exports, by name */
export const ICONS = Object.entries(library)
	.filter(
		(entry): entry is [string, TIcon] => entry[0].endsWith('Icon') && typeof entry[1] !== 'string'
	)
	.sort(([a], [b]) => a.localeCompare(b));
