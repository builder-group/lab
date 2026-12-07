import React from 'react';
import {
	ChevronRightIcon,
	CopyIcon,
	FilePlusIcon,
	Input,
	LinkIcon,
	ListRow,
	ListSubmenu,
	MenuTrailing,
	PencilIcon,
	PopoverItem,
	PopoverLabel,
	PopoverSeparator,
	PopupSurface,
	Trash2Icon,
	useListNavigation,
	useSubmenuAim
} from '@/components';
import { foldText } from '@/lib';
import { Row, Section } from '../kit/Section';

/**
 * The lists whose focus stays elsewhere, in a search field or the editor: their row in every state, pinned, and one
 * live, which every such list shares the keys of
 */
export const Lists: React.FC = () => {
	const aim = useSubmenuAim();
	return (
		<Section
			title="ListRow and PopupSurface"
			doc="A list whose keys come from a field or the editor, which keeps focus: the / menu, the block menu, a page's ⋯, ⌘K and the pickers"
		>
			<Row
				label="Row states"
				rule="Default, highlighted, disabled, checked, danger, danger highlighted, a shortcut and an open submenu; one highlight everywhere, /4 doubled in dark"
				isWide
			>
				<PopupSurface className="w-(--w-menu) p-1">
					<PopoverLabel>Page</PopoverLabel>
					<ListRow>
						<FilePlusIcon />
						Default row
					</ListRow>
					<ListRow data-highlighted="">
						<PencilIcon />
						Highlighted row
						<MenuTrailing>⌘E</MenuTrailing>
					</ListRow>
					<ListRow isDisabled>
						<LinkIcon />
						Disabled row
					</ListRow>
					<ListRow isChecked>Checked row</ListRow>
					<ListRow data-popup-open="">
						Submenu open
						<MenuTrailing>
							Table
							<ChevronRightIcon className="text-faint size-(--icon-sm)" />
						</MenuTrailing>
					</ListRow>
					<PopoverSeparator />
					<ListRow intent="error">
						<Trash2Icon />
						Danger row
					</ListRow>
					<ListRow intent="error" data-highlighted="">
						<Trash2Icon />
						Danger row, highlighted
					</ListRow>
				</PopupSurface>
			</Row>
			<Row
				label="Keyboard highlight"
				rule="A highlight the arrows or Tab moved adds a 2px ring 2px off the row, as Notion's; the pointer's is the fill alone"
			>
				<PopupSurface data-keyboard-nav="" className="w-(--w-menu-sm) p-1">
					<ListRow>
						<FilePlusIcon />
						Duplicate
					</ListRow>
					<ListRow data-highlighted="">
						<PencilIcon />
						Rename
					</ListRow>
					<ListRow>
						<LinkIcon />
						Copy link
					</ListRow>
				</PopupSurface>
			</Row>
			<Row
				label="ListSubmenu"
				rule="Beside its row, outside the menu's edge, on the left where the window has no room, moved up to fit; a row crossed on the way to it leaves it open"
				isWide
			>
				<PopupSurface className="relative mb-16 w-(--w-menu-sm) p-1">
					<ListRow>
						<FilePlusIcon />
						Duplicate
					</ListRow>
					<ListRow data-popup-open="">
						Turn into
						<MenuTrailing>
							<ChevronRightIcon className="text-faint size-(--icon-sm)" />
						</MenuTrailing>
					</ListRow>
					<ListSubmenu label="Turn into" top={32} aim={aim}>
						<ListRow isChecked>Text</ListRow>
						<ListRow data-highlighted="">Heading 1</ListRow>
						<ListRow>To-do list</ListRow>
					</ListSubmenu>
				</PopupSurface>
			</Row>
			<Row
				label="Live"
				rule="Type to narrow, ↑ and ↓ move past disabled rows and round, the pointer highlights, Enter picks; the field keeps focus"
				isWide
			>
				<LiveList />
			</Row>
			<Row
				label="PopoverItem"
				rule="A row of actions that takes focus itself, highlighted on hover and by Tab, for popovers without a field"
			>
				<PopupSurface className="w-(--w-menu-sm) p-1">
					<PopoverItem>
						<CopyIcon />
						Duplicate
					</PopoverItem>
					<PopoverItem isChecked>Checked</PopoverItem>
				</PopupSurface>
			</Row>
		</Section>
	);
};

const LiveList: React.FC = () => {
	const [query, setQuery] = React.useState('');
	const [picked, setPicked] = React.useState<string | null>(null);
	const listRef = React.useRef<HTMLDivElement>(null);
	const needle = foldText(query.trim());
	const shown = ACTIONS.filter((action) => foldText(action.label).includes(needle));
	const navigation = useListNavigation({
		count: shown.length,
		resetKey: needle,
		initial: needle === '' ? -1 : 0,
		isDisabled: (index) => shown[index]?.isDisabled === true,
		listRef
	});
	return (
		<PopupSurface className="flex w-(--w-menu) flex-col p-1">
			<Input
				size="sm"
				value={query}
				placeholder="Search actions…"
				aria-label="Search actions"
				onChange={(event) => setQuery(event.target.value)}
				onKeyDown={(event) => {
					if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
						event.preventDefault();
						navigation.move(event.key === 'ArrowDown' ? 1 : -1);
					} else if (event.key === 'Enter') {
						setPicked(shown[navigation.active]?.label ?? null);
					}
				}}
				className="mb-1"
			/>
			<div ref={listRef} role="listbox" aria-label="Actions" className="max-h-40 overflow-y-auto">
				{shown.map((action, index) => (
					<ListRow
						key={action.label}
						isDisabled={action.isDisabled}
						{...navigation.row(index, { isClearedOnLeave: true })}
						onClick={() => setPicked(action.label)}
					>
						{action.label}
					</ListRow>
				))}
			</div>
			<p className="text-subtle px-2 pt-1 text-xs">
				{picked != null ? `Picked ${picked}` : 'Nothing picked yet'}
			</p>
		</PopupSurface>
	);
};

const ACTIONS = [
	{ label: 'Copy link', isDisabled: false },
	{ label: 'Duplicate', isDisabled: false },
	{ label: 'Rename', isDisabled: true },
	{ label: 'Move to…', isDisabled: false },
	{ label: 'Move to Trash', isDisabled: false }
];
