import type React from 'react';
import { cn } from '@/lib';
import {
	OptionBadge,
	PROPERTY_TYPES,
	PropertyIcon,
	PropertyValue,
	type TProperty,
	type TPropertyType
} from '../../database';
import type { TCategoryContent } from '../categories';
import { Row, Section } from '../kit/Section';

const Database: React.FC = () => (
	<>
		<Section
			title="Property values"
			doc="One PropertyValue per type wherever a value shows; each place sets the value's size, --value-text, and PropertyValue reads it"
		>
			{PROPERTY_TYPES.map(({ type, label }) => (
				<Row key={type} label={label} rule={VALUES[type].rule} isWide>
					<div className="grid w-full grid-cols-3 gap-3">
						{PLACES.map((place) => (
							<div key={place.label} className="flex min-w-0 flex-col gap-1">
								<span className="text-subtle text-xs">{place.label}</span>
								<span className={cn('flex h-8 min-w-0 items-center', place.className)}>
									<PropertyValue
										property={VALUES[type].property}
										value={VALUES[type].value}
										// A checkbox as a row that can be ticked shows it, rather than disabled
										onToggle={() => undefined}
									/>
								</span>
							</div>
						))}
					</div>
				</Row>
			))}
			<Row
				label="Wrapping"
				rule="One line, ending in an ellipsis, in a cell; wrapping onto more lines in a page's properties"
				isWide
			>
				<span className="w-40">
					<PropertyValue property={TAGS} value={TAG_VALUES} />
				</span>
				<span className="kioku-properties w-40">
					<PropertyValue property={TAGS} value={TAG_VALUES} isWrapped />
				</span>
			</Row>
		</Section>
		<Section
			title="Options and icons"
			doc="An option's pill in its stored color, and each type's icon beside a property's name"
		>
			<Row
				label="Option colors"
				rule="Notion's ten, a fill and a text per theme; default is a wash of base-content"
				isWide
			>
				{OPTION_COLORS.map((color) => (
					<OptionBadge key={color} property={COLORED} option={color} />
				))}
			</Row>
			<Row
				label="PropertyIcon"
				rule="Faint and 14px, before the name in a header, a picker or a page's properties"
				isWide
			>
				{PROPERTY_TYPES.map(({ type, label }) => (
					<span key={type} className="text-muted flex items-center gap-1 text-xs">
						<PropertyIcon property={VALUES[type].property} />
						{label}
					</span>
				))}
			</Row>
		</Section>
	</>
);

/** Where a value shows, each setting its size as that place does */
const PLACES = [
	{
		label: 'Table cell, list row',
		className: 'text-(length:--content-table) [--value-text:var(--content-table)]'
	},
	{
		label: 'Card',
		className: '[--value-line:var(--content-card-line)] [--value-text:var(--content-card)]'
	},
	{ label: 'Page property', className: 'kioku-properties' }
] as const;

const OPTION_COLORS = [
	'default',
	'gray',
	'brown',
	'orange',
	'yellow',
	'green',
	'blue',
	'purple',
	'pink',
	'red'
] as const;

const COLORED: TProperty = {
	name: 'Color',
	type: 'select',
	options: [...OPTION_COLORS],
	optionColors: Object.fromEntries(OPTION_COLORS.map((color) => [color, color]))
};

const TAGS: TProperty = {
	name: 'Tags',
	type: 'multi_select',
	options: ['Reading', 'Home', 'Errands', 'Health'],
	optionColors: { Reading: 'blue', Home: 'green', Errands: 'orange', Health: 'pink' }
};

const TAG_VALUES = ['Reading', 'Home', 'Errands', 'Health'];

/** A value of each type as a row holds it, and the rule it shows by; a new type fails typecheck until it has one */
const VALUES: Record<TPropertyType, { property: TProperty; value: unknown; rule: string }> = {
	text: {
		property: { name: 'Notes', type: 'text' },
		value: 'Read on the train',
		rule: 'Plain text, cut at the end'
	},
	number: {
		property: { name: 'Price', type: 'number', format: 'currency', currency: 'EUR' },
		value: 1234.5,
		rule: 'Digits one width, in its format'
	},
	select: {
		property: { name: 'Kind', type: 'select', options: ['Book'], optionColors: { Book: 'purple' } },
		value: 'Book',
		rule: "The option's pill"
	},
	multi_select: { property: TAGS, value: TAG_VALUES.slice(0, 2), rule: 'Pills side by side' },
	status: {
		property: {
			name: 'Status',
			type: 'status',
			options: ['In progress'],
			groups: { 'In progress': 'doing' },
			optionColors: { 'In progress': 'blue' }
		},
		value: 'In progress',
		rule: "A select's pill, grouped as To-do, In progress and Complete"
	},
	date: {
		property: { name: 'Due', type: 'date' },
		value: { start: '2026-12-04', end: '2026-12-06' },
		rule: "A day or a range, in Kioku's one date style"
	},
	checkbox: {
		property: { name: 'Done', type: 'checkbox' },
		value: true,
		rule: "The to-do's box, ticked in place"
	},
	url: {
		property: { name: 'Link', type: 'url' },
		value: 'https://www.notion.so/help',
		rule: 'Its site, underlined, the whole address on hover; ↗ opens it'
	},
	email: {
		property: { name: 'Email', type: 'email' },
		value: 'ada@example.com',
		rule: 'Underlined; ↗ writes a mail'
	},
	phone: {
		property: { name: 'Phone', type: 'phone' },
		value: '+44 20 7946 0000',
		rule: 'Underlined; ↗ calls'
	},
	files: {
		property: { name: 'Files', type: 'files' },
		value: ['minutes.pdf', 'cover.png'],
		rule: 'Each file a chip with its kind'
	},
	created: {
		property: { name: 'Created', type: 'created' },
		value: '2026-11-30T12:54',
		rule: 'When the page was made, with its time'
	},
	edited: {
		property: { name: 'Edited', type: 'edited' },
		value: '2026-12-02T09:10',
		rule: 'The last change, with its time'
	},
	relation: {
		property: { name: 'Project', type: 'relation' },
		value: [{ title: 'Field notes', path: 'design-preview/Field notes.md' }],
		rule: 'A chip per related page, its icon and title'
	},
	rollup: {
		property: { name: 'Done', type: 'rollup', function: 'percent_checked' },
		value: 0.5,
		rule: 'What it sums up, in the format its function gives'
	},
	formula: {
		property: { name: 'Days left', type: 'formula' },
		value: 2,
		rule: 'Its result, as the type it comes out as'
	}
};

export const DATABASE: TCategoryContent = {
	Examples: Database,
	covers: []
};
