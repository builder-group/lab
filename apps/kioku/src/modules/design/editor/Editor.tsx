import React from 'react';
import {
	COLOR_ROWS,
	COLOR_SECTIONS,
	ColorSwatch,
	KernelEditor,
	SlashMenuPreview
} from '../../editor';
import type { TCategoryContent } from '../categories';
import { Row, Section } from '../kit/Section';

const Editor: React.FC = () => (
	<>
		<Section
			title="A live page"
			doc="The real editor on a page of its own that is never saved: the handle, the / menu, the block menu and the toolbars, as a page has them"
		>
			<Row
				label="Try it"
				rule="Hover a block for its ⋮⋮ handle and click it, type / on an empty line, select text for the toolbar, ⌘/ for the block menu"
				isWide
			>
				<LiveEditor />
			</Row>
		</Section>
		<Section
			title="The / menu"
			doc="Blocks to add or turn the line into, on the list every editor popup shares: the editor keeps the caret and sends the keys"
		>
			<Row
				label="Before typing"
				rule="Suggested first, the blocks used last and common ones, then every block by group with its Markdown shortcut"
				isWide
			>
				<SlashMenuPreview />
			</Row>
			<Row
				label="Filtered"
				rule="The best matches for what was typed, then on a line with text their Turn into rows"
				isWide
			>
				<SlashMenuPreview query="head" hasText />
			</Row>
		</Section>
		<Section
			title="ColorSwatch"
			doc="Notion's Color menu: an A in each text color, then on each background"
		>
			{(['color', 'background'] as const).map((key) => (
				<Row key={key} label={COLOR_SECTIONS[key]} rule={SWATCH_RULES[key]}>
					{COLOR_ROWS.filter((row) => row.key === key).map((row) => (
						<span key={row.color} title={row.label}>
							<ColorSwatch row={row} />
						</span>
					))}
				</Row>
			))}
		</Section>
	</>
);

/** The editor on the fixture page, as tall as its text; edits stay in memory */
const LiveEditor: React.FC = () => (
	<div className="bg-base-200 w-full rounded-(--radius-card) py-4 pr-6 pl-14">
		<KernelEditor
			initial={PAGE}
			path="design-preview.md"
			viewStateKey="design-preview"
			readOnly={false}
			onChange={() => undefined}
			onOpenLink={() => undefined}
			watchLinkIcon={() => () => undefined}
			lastEdit={() => Promise.resolve(null)}
			moveTo={() => Promise.reject(new Error('The preview page moves nothing'))}
		/>
	</div>
);

const SWATCH_RULES = {
	color: 'Text at 54% lightness in light and 70% in dark, every hue at 4.5:1 or more on the page',
	background: 'A tint at 95% in light and 34% in dark; Default background is no fill'
} as const;

const PAGE = `## Field notes

Some **bold**, some *italic* and a [link](https://example.com). Select a word for the toolbar.

- A bullet with a handle to its left
- [ ] A to-do, not done yet

> A quote, which Turn into can make a callout

\`\`\`js
const greeting = 'hello';
\`\`\`
`;

export const EDITOR: TCategoryContent = {
	Examples: Editor,
	covers: []
};
