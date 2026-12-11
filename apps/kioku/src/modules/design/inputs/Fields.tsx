import React from 'react';
import {
	Checkbox,
	CHECKBOX_SIZES,
	ChoiceTiles,
	Input,
	INPUT_FONTS,
	INPUT_VARIANTS,
	InputGroup,
	Kbd,
	LayoutGridIcon,
	ListIcon,
	SearchField,
	SearchFieldButton,
	SearchIcon,
	SegmentedControl,
	Select,
	Slider,
	SliderEnds,
	SquareKanbanIcon,
	Switch,
	SwitchMark,
	Table2Icon,
	Textarea,
	type TInputVariant
} from '@/components';
import { Row, Section, States, SurfaceStrip } from '../kit/Section';

/** Text fields and the controls that set a value in place */
export const Fields: React.FC = () => (
	<>
		<Section
			title="Input"
			doc="A text field, macOS's: a 1px edge at the separator on the field's fill; a field that edits a value draws macOS's focus ring while it has the caret, a field that filters a list draws none"
			props="variant: default | filter | blank | ghost | cell · font: sans | mono | numeric · and an input's"
		>
			{INPUT_VARIANTS.map((variant) => (
				<Row key={variant} label={variant} rule={INPUT_RULES[variant]}>
					<Input variant={variant} defaultValue={INPUT_PLACEHOLDERS[variant]} className="w-48" />
				</Row>
			))}
			<Row
				label="Fonts"
				rule="mono for paths, addresses and code; numeric keeps digits one width in a column"
			>
				{INPUT_FONTS.map((font) => (
					<Input key={font} font={font} defaultValue={FONT_EXAMPLES[font]} className="w-36" />
				))}
			</Row>
			<Row
				label="States"
				rule="Rest; with the caret, macOS's 3px ring at half the accent, by click or keys alike; invalid, a red edge until the text is valid; disabled, its text at the disabled color"
			>
				<States states={['rest', 'focus']}>
					{(pin) => (
						<Input data-pin={pin['data-pin']} defaultValue="Field notes" className="w-32" />
					)}
				</States>
				<Input aria-invalid defaultValue="not a date" className="w-32" />
				<Input isDisabled defaultValue="Disabled" className="w-32" />
			</Row>
			<Row
				label="On every surface"
				rule="The fill is base-100 on all four, so a field reads as a field"
				isWide
			>
				<SurfaceStrip>
					<Input placeholder="Search" className="w-40" />
					<Checkbox defaultChecked aria-label="Checked" />
					<Switch defaultChecked aria-label="On" />
				</SurfaceStrip>
			</Row>
		</Section>
		<Section
			title="SearchField, InputGroup and Textarea"
			doc="A search field, a field with an icon at its start, and one that grows with its text"
			props="SearchField and InputGroup take an input's props; SearchFieldButton children, trailing; Textarea variant: default | blank"
		>
			<Row
				label="SearchField"
				rule="The filter field of every popup, a menu's and a picker's search alike: the field's frame and corner, no ring, its placeholder saying what it searches"
			>
				<SearchField placeholder="Search" aria-label="Search" className="w-56" />
			</Row>
			<Row
				label="SearchFieldButton"
				rule="macOS's search capsule with its magnifying glass, for a button on the window that opens a search elsewhere, such as the sidebar's ⌘K"
			>
				<SearchFieldButton trailing={<Kbd variant="chip">⌘K</Kbd>} className="w-56">
					Search
				</SearchFieldButton>
			</Row>
			<Row label="InputGroup" rule="Any icon, faint and 14px, the text starting after it">
				<InputGroup icon={<SearchIcon />} placeholder="Search pages in Trash" className="w-56" />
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
			<SliderRow />
			<Row
				label="Switch"
				rule="macOS's mini switch, 36 × 16 with a 22 × 14 pill: the accent when on, the off fill when off; a single setting that applies at once. Props: checked, defaultChecked, onCheckedChange, isDisabled"
			>
				<States states={['rest', 'focus', 'disabled']}>
					{(pin) => <Switch defaultChecked aria-label="On" {...pin} />}
				</States>
				<States states={['rest', 'disabled']}>
					{(pin) => <Switch aria-label="Off" {...pin} />}
				</States>
				<span className="text-subtle text-xs">SwitchMark, as a menu row draws it</span>
				<SwitchMark isOn />
			</Row>
			<Row
				label="Checkbox"
				rule="macOS's: regular 16, small 14 in a Settings row or a menu, radius 4, the strong separator's edge, the accent when checked; mixed for a group partly ticked. Props: size: small | regular, checked, indeterminate, isDisabled"
			>
				{CHECKBOX_SIZES.map((size) => (
					<span key={size} className="flex items-center gap-2">
						<Checkbox size={size} aria-label="Off" />
						<Checkbox size={size} defaultChecked aria-label="On" />
						<Checkbox size={size} indeterminate aria-label="Mixed" />
						<Checkbox size={size} isDisabled aria-label="Disabled" />
						<Checkbox size={size} data-pin="focus" defaultChecked aria-label="Focused" />
						<span className="text-subtle text-xs">{size}</span>
					</span>
				))}
			</Row>
		</Section>
	</>
);

const SelectRows: React.FC = () => {
	const [value, setValue] = React.useState<'automatic' | 'manual'>('automatic');
	const [condition, setCondition] = React.useState<'is' | 'is_not'>('is');
	return (
		<>
			<Row
				label="Select: popup"
				rule="macOS's pop-up button with its ⌃⌄ glyph, in Settings and a dialog's form: default as a field, ghost without a bezel in a Settings row; its list opens over it, the chosen row on the value with its check before the label"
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
					size="regular"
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
				label="Select: dropdown"
				rule="Notion's choice inside a popover, the value with a small ⌄, whose list drops down under it: default as a field, such as a filter rule's property, ghost as quiet text, such as a filter's “Is ⌄”, bare as a chip's segment"
			>
				<Select
					kind="dropdown"
					label="Make versions"
					value={value}
					onValueChange={setValue}
					options={VERSION_OPTIONS}
					className="w-40"
				/>
				<Select
					kind="dropdown"
					variant="ghost"
					size="small"
					label="Condition"
					value={condition}
					onValueChange={setCondition}
					options={CONDITION_OPTIONS}
				/>
				<Select
					kind="dropdown"
					variant="bare"
					label="Condition"
					value={condition}
					onValueChange={setCondition}
					options={CONDITION_OPTIONS}
					className="text-subtle text-sm"
				>
					{condition === 'is' ? 'is' : 'is not'}
				</Select>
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
		<>
			<Row
				label="SegmentedControl"
				rule="Two to four options of one width on the track, the chosen one raised, as tabs and modes are: a choice that changes what a pane or a sheet shows. Props: value, onValueChange, options, label, variant, size"
			>
				<SegmentedControl value={value} onValueChange={setValue} options={THEME_OPTIONS} />
			</Row>
			<Row
				label="form"
				rule="macOS 27's in a form: the chosen segment filled with the accent at full height, a hairline between two that aren't chosen; a setting's value, such as Theme"
			>
				<SegmentedControl
					variant="form"
					value={value}
					onValueChange={setValue}
					options={THEME_OPTIONS}
				/>
			</Row>
		</>
	);
};

const TilesRow: React.FC = () => {
	const [value, setValue] = React.useState<'table' | 'board' | 'list' | 'gallery'>('table');
	return (
		<Row
			label="ChoiceTiles"
			rule="Three to a row unless laid otherwise, an icon above the label; the choice is edged in primary, ← → move it a tile and ↑ ↓ a row of the grid as laid out"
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

const SliderRow: React.FC = () => {
	const [value, setValue] = React.useState(1.1);
	return (
		<Row
			label="Slider"
			rule="macOS's: a 6px track in the control fill, the accent up to a white 20 × 16 knob, a dot under the track for each step with hasTicks; SliderEnds puts a small and a large A beside a slider that sizes something, and its percentage after. scrubber is a playback position, QuickTime's and Music's: a 4px track played in the secondary gray, its small round knob only under the pointer, on the keys or while dragged. Props: variant: default | scrubber, min, max, step, value, onValueChange, hasTicks, isDisabled"
		>
			<SliderEnds value={value}>
				<Slider
					aria-label="Size"
					min={0.85}
					max={1.3}
					step={0.05}
					hasTicks
					value={value}
					onValueChange={setValue}
					className="w-40"
				/>
			</SliderEnds>
			<Slider aria-label="Volume" defaultValue={40} className="w-32" />
			<Slider aria-label="Disabled" defaultValue={60} isDisabled className="w-32" />
			<Slider aria-label="Position" variant="scrubber" defaultValue={30} className="w-40" />
		</Row>
	);
};

const INPUT_RULES: Record<TInputVariant, string> = {
	default:
		'A field that edits a value, on a card, a menu or a dialog: a name, a date, an address; ringed while it has the caret',
	filter:
		"A field that filters a list as it is typed in: a menu's, a picker's or Trash's search, find in page; no ring, its focus implicit, as Spotlight's and Notion's",
	blank: 'No edge or fill, inside something that draws its own, such as a search bar',
	ghost:
		'A title renamed in place: its edge shows on hover and while editing, and it sizes to its text',
	cell: 'A value edited in a list: a hover fill, no edge'
};

const INPUT_PLACEHOLDERS: Record<TInputVariant, string> = {
	default: 'Workspace name',
	filter: 'Filter by…',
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

const CONDITION_OPTIONS = [
	{ value: 'is', label: 'Is' },
	{ value: 'is_not', label: 'Is not' }
] as const;

const THEME_OPTIONS = [
	{ value: 'light', label: 'Light' },
	{ value: 'dark', label: 'Dark' },
	{ value: 'system', label: 'System' }
] as const;
