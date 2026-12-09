import React from 'react';
import {
	Button,
	Calendar,
	ChevronDownIcon,
	DatePicker,
	DragHandle,
	EmojiCell,
	EmojiPicker,
	GutterHint,
	Picker,
	PopoverItem,
	PopoverSubContent,
	PopoverSubmenu,
	PopoverSubTrigger,
	SearchList,
	type TSearchListItem
} from '@/components';
import { isoDay, type TDateRange } from '@/lib';
import { Row, Section } from '../kit/Section';

/** The panels that pick a day, an emoji or an item, drawn here on a card as their popover holds them */
export const Pickers: React.FC = () => (
	<>
		<Section
			title="DatePicker and Calendar"
			doc="Notion's date panel: a field for the day, the month, then End date and Include time"
		>
			<Row
				label="One day"
				rule="Today is ringed, the day filled; the week starts as Kioku settings say"
				isWide
			>
				<DateExample hasEnd hasTime hasFormat />
			</Row>
			<Row
				label="Range"
				rule="Is between: always a range, picked start then end, previewed on hover"
				isWide
			>
				<DateExample isRangeOnly />
			</Row>
			<Row
				label="Calendar"
				rule="The month alone, for a filter's day; arrows walk days, Page Up and Down months"
			>
				<CalendarExample />
			</Row>
		</Section>
		<Section
			title="EmojiPicker"
			doc="A page's icon: recent emoji first, the categories, search, skin tone and Remove"
		>
			<Row
				label="With Remove"
				rule="Remove shows only while an icon is set; Upload is the caller's. The bar at the foot jumps to a category and marks the one in view, and hides while a search filters the list"
				isWide
			>
				<div className="bg-overlay border-separator shadow-overlay w-(--w-picker) rounded-(--radius-overlay) border-[0.5px]">
					<EmojiPicker
						onPick={() => undefined}
						onRemove={() => undefined}
						className="h-(--h-picker)"
					/>
				</div>
			</Row>
			<Row
				label="EmojiCell"
				rule="One emoji of a grid, the picker's and the : menu's, highlighted as a list's row by the pointer or the keys"
			>
				<EmojiCell className="list-row-hover">🌱</EmojiCell>
				<EmojiCell data-highlighted="">🌿</EmojiCell>
			</Row>
		</Section>
		<Section
			title="SearchList"
			doc="A search over choices inside a popover; the field keeps focus and the arrows move the highlight"
		>
			<Row
				label="Results"
				rule="Groups under their label, the chosen one checked, Enter picks the highlight"
				isWide
			>
				<SearchExample />
			</Row>
			<Row label="Create" rule="A query no item has offers to create it, at the end" isWide>
				<SearchExample query="Errands" onCreate />
			</Row>
			<Row
				label="Nothing found"
				rule={'"No results", Notion\'s words, and a hint before typing'}
				isWide
			>
				<SearchExample query="zzz" />
			</Row>
		</Section>
		<Section title="Picker" doc="A searchable list opened from any trigger, such as a select cell">
			<Row
				label="One or many"
				rule="One closes on a pick; many stays open and ticks; Clear shows once something is set"
			>
				<PickerExample />
				<PickerExample isMultiple />
			</Row>
		</Section>
		<Section
			title="DragHandle"
			doc="Notion's ⋮⋮ beside a block or a table row: drag to move, click for its menu"
		>
			<Row label="Idle and hovered" rule="Faint until hovered; its tooltip says both what it does">
				<DragHandle menuKeys="⌘/" />
				<span className="bg-overlay border-separator shadow-overlay rounded border-[0.5px] px-2 py-1 text-xs font-medium">
					<GutterHint
						lines={[
							['Drag', 'to move'],
							['Click', 'or ⌘/ to open menu']
						]}
					/>
				</span>
			</Row>
		</Section>
	</>
);

const DateExample: React.FC<{
	hasEnd?: boolean;
	hasTime?: boolean;
	/** Shows a caller's setting, a property's Date format, among End date and Include time */
	hasFormat?: boolean;
	isRangeOnly?: boolean;
}> = (props) => {
	const { hasEnd, hasTime, hasFormat = false, isRangeOnly } = props;
	const [format, setFormat] = React.useState('default');
	const [value, setValue] = React.useState<TDateRange | null>({ start: TODAY, end: null });
	return (
		<div className="bg-overlay border-separator shadow-overlay w-(--w-menu-lg) rounded-(--radius-overlay) border-[0.5px] p-2">
			<DatePicker
				value={value}
				onChange={setValue}
				hasEnd={hasEnd}
				hasTime={hasTime}
				isRangeOnly={isRangeOnly}
				today={TODAY}
				settings={
					hasFormat ? (
						<PopoverSubmenu>
							<PopoverSubTrigger value={DATE_FORMATS.find((f) => f.value === format)?.label}>
								Date format
							</PopoverSubTrigger>
							<PopoverSubContent aria-label="Date format" closeOnClick>
								{DATE_FORMATS.map((f) => (
									<PopoverItem
										key={f.value}
										isChecked={f.value === format}
										onClick={() => setFormat(f.value)}
									>
										{f.label}
									</PopoverItem>
								))}
							</PopoverSubContent>
						</PopoverSubmenu>
					) : null
				}
			/>
		</div>
	);
};

const CalendarExample: React.FC = () => {
	const [day, setDay] = React.useState<string | null>(TODAY);
	return <Calendar start={day} today={TODAY} onPick={setDay} className="w-64" />;
};

const SearchExample: React.FC<{ query?: string; onCreate?: boolean }> = (props) => {
	const [query, setQuery] = React.useState(props.query ?? '');
	const [chosen, setChosen] = React.useState('doing');
	return (
		<div className="bg-overlay border-separator shadow-overlay flex h-56 w-(--w-menu) flex-col rounded-(--radius-overlay) border-[0.5px]">
			<SearchList
				items={STATUSES.map((item) => ({ ...item, isSelected: item.value === chosen }))}
				query={query}
				onQueryChange={setQuery}
				onSelect={setChosen}
				onCreate={props.onCreate === true ? () => undefined : undefined}
				hint="Select an option or create one"
				placeholder="Search for an option…"
			/>
		</div>
	);
};

const PickerExample: React.FC<{ isMultiple?: boolean }> = (props) => {
	const [one, setOne] = React.useState<string | null>('Reading');
	const [many, setMany] = React.useState<string[]>(['Home', 'Errands']);
	const trigger = (
		<Button variant="outline">
			{props.isMultiple === true ? `${String(many.length)} tags` : (one ?? 'Empty')}
			<ChevronDownIcon />
		</Button>
	);
	return props.isMultiple === true ? (
		<Picker multiple trigger={trigger} options={TAGS} value={many} onValueChange={setMany} />
	) : (
		<Picker trigger={trigger} options={TAGS} value={one} onValueChange={setOne} />
	);
};

const TODAY = isoDay(new Date());

const DATE_FORMATS = [
	{ value: 'default', label: 'Default' },
	{ value: 'relative', label: 'Relative' }
];

const STATUSES: TSearchListItem<string>[] = [
	{ value: 'todo', label: 'Not started', group: 'To-do' },
	{ value: 'doing', label: 'In progress', group: 'In progress' },
	{ value: 'review', label: 'In review', group: 'In progress' },
	{ value: 'done', label: 'Done', group: 'Complete' }
];

const TAGS = ['Home', 'Errands', 'Reading', 'Work', 'Health'];
