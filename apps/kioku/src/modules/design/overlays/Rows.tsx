import type React from 'react';
import {
	CopyIcon,
	FilePlusIcon,
	Heading1Icon,
	LinkIcon,
	PencilIcon,
	PopupSurface,
	Row,
	ROW_INTENTS,
	ROW_SIZES,
	RowCheck,
	RowTrailing,
	SubmenuTrailing,
	Trash2Icon,
	TypeIcon,
	type TRowSize
} from '@/components';
import { axis, Row as ExampleRow, Section } from '../kit/Section';

/**
 * `Row`, the one row of every floating list, which `MenuItem`, `PopoverItem`, `ListRow` and a select's and a picker's
 * items draw on: its sizes, its parts and each of its states, and the one highlight every list shares
 */
export const Rows: React.FC = () => (
	<Section
		title="Row"
		doc="The one row of every menu, popover, picker, select and list with a search: MenuItem, PopoverItem, ListRow and a select's items are this row on their own Base UI part"
		props={[
			axis('size', ROW_SIZES),
			axis('intent', ROW_INTENTS),
			'isChecked, render · RowTrailing, RowCheck, SubmenuTrailing'
		].join(' · ')}
	>
		<ExampleRow
			label="Sizes"
			rule="menu, AppKit's 24 for menus, context menus and a select's list; picker, Notion's 28 for a list with a search field; blocks, 32 with 20px icons for the / menu. A menu's icons are 16px at SF Regular's weight"
			isWide
		>
			<div className="flex flex-wrap items-start gap-3">
				{ROW_SIZES.map((size) => (
					<PopupSurface key={size} className="w-(--w-menu-sm) p-(--menu-inset)">
						<Row size={size}>
							{SIZE_ICON[size]}
							{size}
						</Row>
						<Row size={size} data-pin="hover">
							<CopyIcon />
							Highlighted
						</Row>
					</PopupSurface>
				))}
			</div>
		</ExampleRow>
		<ExampleRow
			label="States"
			rule="Rest; highlighted by the pointer or the keys alike, the accent with white text and icons; disabled at the disabled text color; the current choice with a check at its end; a danger row, red and highlighted red; a row whose submenu is open"
			isWide
		>
			<PopupSurface className="w-(--w-menu) p-(--menu-inset)">
				<Row>
					<FilePlusIcon />
					Rest
					<RowTrailing>⌘N</RowTrailing>
				</Row>
				<Row data-pin="hover">
					<PencilIcon />
					Highlighted
					<RowTrailing>⌘E</RowTrailing>
				</Row>
				<Row data-disabled="">
					<LinkIcon />
					Disabled
					<RowTrailing>⌘L</RowTrailing>
				</Row>
				<Row isChecked>Checked</Row>
				<Row data-popup-open="">
					Submenu open
					<SubmenuTrailing value="Table" />
				</Row>
				<Row intent="error">
					<Trash2Icon />
					Danger
				</Row>
				<Row intent="error" data-pin="hover">
					<Trash2Icon />
					Danger, highlighted
				</Row>
			</PopupSurface>
		</ExampleRow>
		<ExampleRow
			label="One highlight"
			rule="One switch in the library's tokens, --menu-highlight: accent, macOS's selected content color with white text, the default, or gray, Notion's fill with the row's own colors"
			isWide
		>
			<div className="flex flex-wrap items-start gap-3">
				{HIGHLIGHTS.map((highlight) => (
					<div key={highlight} className="flex flex-col gap-1.5">
						<PopupSurface
							className="w-(--w-menu-sm) p-(--menu-inset)"
							style={{ ['--menu-highlight' as string]: highlight }}
						>
							<Row>
								<TypeIcon />
								Text
							</Row>
							<Row data-pin="hover">
								<Heading1Icon />
								Heading
								<RowTrailing>
									<RowCheck />
								</RowTrailing>
							</Row>
						</PopupSurface>
						<span className="text-subtle text-xs">{highlight}</span>
					</div>
				))}
			</div>
		</ExampleRow>
	</Section>
);

const SIZE_ICON: Record<TRowSize, React.ReactNode> = {
	menu: <CopyIcon />,
	picker: <LinkIcon />,
	blocks: <TypeIcon />
};

const HIGHLIGHTS = ['accent', 'gray'] as const;
