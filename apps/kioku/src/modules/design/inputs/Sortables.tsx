import React from 'react';
import {
	Badge,
	LayoutGridIcon,
	Row as ListRowPart,
	moved,
	SORTABLE_AXES,
	SortableHandle,
	SortableItem,
	SortableList,
	SquareKanbanIcon,
	Tab,
	Table2Icon,
	type TBadgeColor
} from '@/components';
import { axis, Row, Section } from '../kit/Section';

/** A short list dragged into order, in a column by its handles and in a row by its items, live, and lifted, pinned */
export const Sortables: React.FC = () => (
	<Section
		title="SortableList"
		doc="A short list dragged into order, as Notion's options and view tabs: the item lifts, the others slide aside, it settles where let go"
		props={`${axis('axis', SORTABLE_AXES)} · items · onMove · canMove · nameOf · isDisabled; SortableItem's isHandle; SortableHandle`}
	>
		<Row
			label="A column, by its ⋮⋮"
			rule="The handle always shows; Space picks up, ↑ ↓ move, Space drops, Escape puts back; the list's own scroll and a popover's hold"
			isWide
		>
			<ColumnExample />
		</Row>
		<Row
			label="In groups"
			rule="canMove keeps an item among its own group, as a status's options: it stops at the group's edge"
			isWide
		>
			<GroupsExample />
		</Row>
		<Row
			label="A row, by the item"
			rule="Tabs drag themselves after a few pixels, so a click still selects; ⌥← and ⌥→ move one a place"
			isWide
		>
			<RowExample />
		</Row>
		<Row
			label="Lifted"
			rule="The dragged item floats on the popup's surface with a small shadow, over the rows that slide under it"
		>
			<SortableList
				items={['Reading', 'Done']}
				onMove={() => undefined}
				isDisabled
				className="bg-overlay border-separator shadow-overlay w-(--w-menu) rounded-(--radius-overlay) border-[0.5px] p-1"
			>
				<SortableItem id="Reading" render={<ListRowPart />}>
					<SortableHandle />
					<Badge color="info">Reading</Badge>
				</SortableItem>
				<SortableItem id="Done" render={<ListRowPart />} data-sorting="" data-lifted="">
					<SortableHandle />
					<Badge color="success">Done</Badge>
				</SortableItem>
			</SortableList>
		</Row>
	</Section>
);

const ColumnExample: React.FC = () => {
	const [options, setOptions] = React.useState(OPTIONS);
	return (
		<SortableList
			items={options.map((option) => option.name)}
			onMove={(from, to) => setOptions(moved(options, from, to))}
			className="bg-overlay border-separator shadow-overlay flex max-h-36 w-(--w-menu) flex-col overflow-y-auto rounded-(--radius-overlay) border-[0.5px] p-1"
		>
			{options.map((option) => (
				<SortableItem key={option.name} id={option.name} render={<ListRowPart />}>
					<SortableHandle />
					<Badge color={option.color}>{option.name}</Badge>
				</SortableItem>
			))}
		</SortableList>
	);
};

const GroupsExample: React.FC = () => {
	const [options, setOptions] = React.useState(STATUSES);
	return (
		<SortableList
			items={options.map((option) => option.name)}
			onMove={(from, to) => setOptions(moved(options, from, to))}
			canMove={(from, to) => options[from]?.group === options[to]?.group}
			className="bg-overlay border-separator shadow-overlay flex w-(--w-menu) flex-col rounded-(--radius-overlay) border-[0.5px] p-1"
		>
			{options.map((option, i) => (
				<React.Fragment key={option.name}>
					{option.group !== options[i - 1]?.group ? (
						<div className="text-subtle px-2 pt-1 text-xs">{option.group}</div>
					) : null}
					<SortableItem id={option.name} render={<ListRowPart />}>
						<SortableHandle />
						<Badge color={option.color}>{option.name}</Badge>
					</SortableItem>
				</React.Fragment>
			))}
		</SortableList>
	);
};

const RowExample: React.FC = () => {
	const [tabs, setTabs] = React.useState(TABS);
	const [current, setCurrent] = React.useState(TABS[0]?.name ?? '');
	return (
		<SortableList
			axis="x"
			items={tabs.map((tab) => tab.name)}
			onMove={(from, to) => setTabs(moved(tabs, from, to))}
			className="flex items-center gap-0.5"
		>
			{tabs.map(({ name, Icon }) => (
				<SortableItem
					key={name}
					id={name}
					isHandle
					render={<Tab variant="text" isCurrent={name === current} />}
					onClick={() => setCurrent(name)}
				>
					<Icon />
					{name}
				</SortableItem>
			))}
		</SortableList>
	);
};

const OPTIONS: { name: string; color: TBadgeColor }[] = [
	{ name: 'Not started', color: 'neutral' },
	{ name: 'Reading', color: 'info' },
	{ name: 'Waiting', color: 'warning' },
	{ name: 'Done', color: 'success' },
	{ name: 'Dropped', color: 'error' },
	{ name: 'On hold', color: 'accent' },
	{ name: 'Gift', color: 'secondary' }
];

const STATUSES: { name: string; group: string; color: TBadgeColor }[] = [
	{ name: 'Not started', group: 'To-do', color: 'neutral' },
	{ name: 'Next up', group: 'To-do', color: 'primary' },
	{ name: 'Reading', group: 'In progress', color: 'info' },
	{ name: 'Rereading', group: 'In progress', color: 'secondary' },
	{ name: 'Done', group: 'Complete', color: 'success' }
];

const TABS = [
	{ name: 'Table', Icon: Table2Icon },
	{ name: 'Board', Icon: SquareKanbanIcon },
	{ name: 'Gallery', Icon: LayoutGridIcon }
];
