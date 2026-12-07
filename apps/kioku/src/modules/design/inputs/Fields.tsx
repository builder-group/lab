import React from 'react';
import {
	Checkbox,
	ChoiceTiles,
	Input,
	INPUT_FONTS,
	INPUT_SIZES,
	INPUT_VARIANTS,
	InputGroup,
	LayoutGridIcon,
	ListIcon,
	SearchIcon,
	SegmentedControl,
	Select,
	SquareKanbanIcon,
	Switch,
	SwitchMark,
	Table2Icon,
	Textarea,
	type TInputVariant
} from '@/components';
import { Matrix, Row, Section, SurfaceStrip } from '../kit/Section';

/** Text fields and the controls that set a value in place */
export const Fields: React.FC = () => (
	<>
		<Section
			title="Input"
			doc="A text field: a hairline on the input fill, 1px of primary inside it while it has the caret"
		>
			<Row
				label="Variants by size"
				rule="xs 24 in rows and chips, sm 28 in menus and popovers, base 32 in dialogs and Settings"
				isWide
			>
				<Matrix
					rows={INPUT_VARIANTS}
					columns={INPUT_SIZES}
					cell={(variant, size) => (
						<Input
							variant={variant}
							size={size}
							placeholder={INPUT_PLACEHOLDERS[variant]}
							className="w-28"
						/>
					)}
				/>
			</Row>
			{INPUT_VARIANTS.map((variant) => (
				<Row key={variant} label={variant} rule={INPUT_RULES[variant]}>
					<Input
						variant={variant}
						size="sm"
						defaultValue={INPUT_PLACEHOLDERS[variant]}
						className="w-48"
					/>
				</Row>
			))}
			<Row
				label="Fonts"
				rule="mono for paths, addresses and code; numeric keeps digits one width in a column"
			>
				{INPUT_FONTS.map((font) => (
					<Input
						key={font}
						size="sm"
						font={font}
						defaultValue={FONT_EXAMPLES[font]}
						className="w-36"
					/>
				))}
			</Row>
			<Row
				label="States"
				rule="aria-invalid turns the edge red until the text is valid; disabled at 55%"
			>
				<Input size="sm" aria-invalid defaultValue="not a date" className="w-36" />
				<Input size="sm" disabled defaultValue="Disabled" className="w-36" />
			</Row>
			<Row
				label="On every surface"
				rule="The fill is base-100 on all four, so a field reads as a field"
				isWide
			>
				<SurfaceStrip>
					<Input size="sm" placeholder="Search" className="w-40" />
					<Checkbox defaultChecked aria-label="Checked" />
					<Switch defaultChecked aria-label="On" />
				</SurfaceStrip>
			</Row>
		</Section>
		<Section
			title="InputGroup and Textarea"
			doc="A field with an icon at its start, and one that grows with its text"
		>
			<Row label="InputGroup" rule="The icon is faint and 14px, the text starts after it">
				<InputGroup
					icon={<SearchIcon />}
					size="sm"
					placeholder="Search pages in Trash"
					className="w-56"
				/>
			</Row>
			<Row
				label="Textarea"
				rule="Grows from one control height; blank inside a card that draws the edge"
			>
				<Textarea placeholder="Describe this version" className="w-64" />
				<Textarea variant="blank" placeholder="Blank" className="w-40" />
			</Row>
		</Section>
		<Section
			title="Choosing a value"
			doc="Select for a list of values, SegmentedControl for two to four, ChoiceTiles for a few that read by their icon, Switch and Checkbox for on and off"
		>
			<SelectRows />
			<SegmentedRows />
			<TilesRow />
			<Row
				label="Switch"
				rule="A setting that applies at once; it says what is on, never what will happen"
			>
				<Switch defaultChecked aria-label="On" />
				<Switch aria-label="Off" />
				<Switch disabled aria-label="Disabled" />
				<span className="text-subtle text-xs">SwitchMark, as a menu row draws it</span>
				<SwitchMark isOn />
			</Row>
			<Row
				label="Checkbox"
				rule="1px at /72 on any surface; mixed for a group partly ticked; one of many choices"
			>
				<Checkbox aria-label="Off" />
				<Checkbox defaultChecked aria-label="On" />
				<Checkbox indeterminate aria-label="Mixed" />
				<Checkbox disabled aria-label="Disabled" />
			</Row>
		</Section>
	</>
);

const SelectRows: React.FC = () => {
	const [value, setValue] = React.useState<'automatic' | 'manual'>('automatic');
	return (
		<>
			<Row
				label="Select"
				rule="solid as a form field; ghost inside a line of text, such as a filter's condition; xs to base"
			>
				<Select
					label="Make versions"
					value={value}
					onValueChange={setValue}
					options={VERSION_OPTIONS}
				/>
				<Select
					label="Make versions"
					variant="ghost"
					size="xs"
					value={value}
					onValueChange={setValue}
					options={VERSION_OPTIONS}
				/>
				<Select
					label="Empty"
					value={null}
					onValueChange={setValue}
					options={VERSION_OPTIONS}
					placeholder="Choose…"
				/>
			</Row>
			<Row
				label="Select with icons"
				rule="Things named by title, such as databases, show their icon, and a quiet detail only where two titles clash"
			>
				<DatabaseSelect />
			</Row>
		</>
	);
};

const DatabaseSelect: React.FC = () => {
	const [value, setValue] = React.useState<string>('reading-list');
	return (
		<Select
			label="Related database"
			value={value}
			onValueChange={setValue}
			options={[
				{ value: 'projects', label: 'Projects', icon: <Table2Icon /> },
				{
					value: 'reading-list',
					label: 'Reading list',
					icon: <Table2Icon />,
					detail: 'reading-list'
				},
				{
					value: 'archive/reading-list',
					label: 'Reading list',
					icon: <Table2Icon />,
					detail: 'archive/reading-list'
				}
			]}
		/>
	);
};

const SegmentedRows: React.FC = () => {
	const [value, setValue] = React.useState<'light' | 'dark' | 'system'>('system');
	return (
		<Row
			label="SegmentedControl"
			rule="sm beside buttons, xs in a header's row of controls; the card slides to the choice"
		>
			<SegmentedControl value={value} onValueChange={setValue} options={THEME_OPTIONS} />
			<SegmentedControl size="xs" value={value} onValueChange={setValue} options={THEME_OPTIONS} />
		</Row>
	);
};

const TilesRow: React.FC = () => {
	const [value, setValue] = React.useState<'table' | 'board' | 'list' | 'gallery'>('table');
	return (
		<Row
			label="ChoiceTiles"
			rule="Three to a row, an icon above the label; the choice is edged in primary and the arrows move it"
		>
			<ChoiceTiles
				label="Layout"
				value={value}
				onValueChange={setValue}
				options={[
					{ value: 'table', label: 'Table', icon: <Table2Icon /> },
					{ value: 'board', label: 'Board', icon: <SquareKanbanIcon /> },
					{ value: 'list', label: 'List', icon: <ListIcon /> },
					{ value: 'gallery', label: 'Gallery', icon: <LayoutGridIcon /> }
				]}
				className="w-(--w-menu)"
			/>
		</Row>
	);
};

const INPUT_RULES: Record<TInputVariant, string> = {
	default: 'A form field on a card, a menu or a dialog',
	blank: 'No edge or fill, inside something that draws its own, such as a search bar',
	ghost:
		'A title renamed in place: its edge shows on hover and while editing, and it sizes to its text',
	cell: 'A value edited in a list: a hover fill, no edge'
};

const INPUT_PLACEHOLDERS: Record<TInputVariant, string> = {
	default: 'Workspace name',
	blank: 'Search actions…',
	ghost: 'Untitled',
	cell: 'Empty'
};

const FONT_EXAMPLES: Record<(typeof INPUT_FONTS)[number], string> = {
	sans: 'Field notes',
	mono: 'notes/daily.md',
	numeric: '1,234.50'
};

const VERSION_OPTIONS = [
	{ value: 'automatic', label: 'Automatically' },
	{ value: 'manual', label: 'Only when I save' }
] as const;

const THEME_OPTIONS = [
	{ value: 'light', label: 'Light' },
	{ value: 'dark', label: 'Dark' },
	{ value: 'system', label: 'System' }
] as const;
