import React from 'react';
import {
	ActionMenu,
	Badge,
	Button,
	ChevronDownIcon,
	ContextMenu,
	ContextMenuContent,
	ContextMenuTrigger,
	CopyIcon,
	FilePlusIcon,
	LinkIcon,
	Menu,
	MenuCheckboxItem,
	MenuContent,
	MenuFoot,
	MenuFootLink,
	MenuGroup,
	MenuItem,
	MenuLabel,
	MenuRadioGroup,
	MenuRadioItem,
	MenuSearch,
	MenuSeparator,
	MenuShortcut,
	MenuSubContent,
	MenuSubmenu,
	MenuSubTrigger,
	MenuSwitchItem,
	MenuTrailing,
	MenuTrigger,
	PencilIcon,
	PointerActionMenu,
	PointerMenu,
	PopupSurface,
	StarIcon,
	Trash2Icon,
	TypeIcon
} from '@/components';
import { Pinned, Row, Section } from '../kit/Section';

/** `Menu` pinned open with every kind of row, then the menus that open at a point */
export const Menus: React.FC = () => (
	<Section
		title="Menu"
		doc="A list of actions from a trigger, AppKit's: 5px of inset, 24px rows with muted 16px icons, 11px separator bands, 24px group labels in 11/14 semibold, shortcuts and values at the end; it fits its rows, at least 160px wide"
		props="side, align, sideOffset, collisionAvoidance · rows: MenuItem, MenuCheckboxItem, MenuSwitchItem, MenuRadioItem, MenuSubTrigger · MenuLabel, MenuSeparator, MenuFoot"
	>
		<Row
			label="Pinned open"
			rule="Every kind of row: action, shortcut, switch, checkbox, radio, submenu with its value, danger"
			isWide
		>
			<Pinned className="h-88">
				<Menu open opener="trigger" modal={false}>
					<MenuTrigger render={<Button variant="ghost" data-popup-open="" />}>
						Page actions
						<ChevronDownIcon />
					</MenuTrigger>
					<MenuContent collisionAvoidance={PINNED} className="w-(--w-menu)">
						<MenuRows />
					</MenuContent>
				</Menu>
			</Pinned>
		</Row>
		<Row
			label="Live"
			rule="Click: arrow keys walk the rows, a letter jumps, → opens a submenu, Escape gives focus back"
		>
			<Menu>
				<MenuTrigger render={<Button variant="outline" />}>
					Open menu
					<ChevronDownIcon />
				</MenuTrigger>
				<MenuContent className="w-(--w-menu)">
					<MenuRows />
				</MenuContent>
			</Menu>
		</Row>
		<Row
			label="Foot"
			rule="One small, muted line last, under a rule, for what the menu says, such as the version, with a link at most"
		>
			<Menu>
				<MenuTrigger render={<Button variant="outline" />}>
					Workspace
					<ChevronDownIcon />
				</MenuTrigger>
				<MenuContent className="w-(--w-menu)">
					<MenuItem>Open another workspace…</MenuItem>
					<MenuItem>Trash</MenuItem>
					<MenuSeparator />
					<MenuFoot>
						<span>v0.0.1</span>
						<span aria-hidden>·</span>
						<MenuFootLink>License</MenuFootLink>
					</MenuFoot>
				</MenuContent>
			</Menu>
		</Row>
		<Row
			label="Search"
			rule="A searchable menu or picker heads its list with one bordered field, a regular field's 26, its chips inside it where it has them"
		>
			<MenuSearch placeholder="Search actions…" aria-label="Search actions" className="w-64" />
			<MenuSearch
				placeholder="Search or create"
				aria-label="Search or create"
				leading={
					<Badge variant="tint" color="primary">
						Alpha
					</Badge>
				}
				className="w-64"
			/>
		</Row>
		<Row label="ContextMenu" rule="The same rows at the pointer on right click, for one object">
			<ContextMenu>
				<ContextMenuTrigger className="border-separator-strong text-subtle flex h-16 w-56 items-center justify-center rounded border border-dashed text-sm">
					Right-click here
				</ContextMenuTrigger>
				<ContextMenuContent className="w-(--w-menu)">
					<MenuRows />
				</ContextMenuContent>
			</ContextMenu>
		</Row>
		<Row
			label="PointerMenu"
			rule="One menu for every row of a list or table, opened where the row was right-clicked"
		>
			<PointerMenuExample />
		</Row>
		<Row
			label="ActionMenu"
			rule="The menu every handle and ⋯ opens, a page's, a block's and a row's: Search actions… first with the caret, then the actions in groups, the matches alone once something is typed. Props: label, groups, onClose; PointerActionMenu opens it at a point"
		>
			<Pinned>
				<PopupSurface className="flex w-(--w-menu) flex-col p-(--menu-inset)">
					<ActionMenu label="Row actions" groups={ACTIONS} onClose={() => undefined} />
				</PopupSurface>
			</Pinned>
		</Row>
		<Row
			label="PointerActionMenu"
			rule="An ActionMenu at a point, as a row's ⋮⋮ and right-click open it"
		>
			<PointerActionMenuExample />
		</Row>
	</Section>
);

const ACTIONS = [
	[
		{ id: 'link', label: 'Copy link', icon: LinkIcon, run: () => undefined },
		{ id: 'duplicate', label: 'Duplicate', icon: CopyIcon, run: () => undefined }
	],
	[{ id: 'trash', label: 'Move to Trash', icon: Trash2Icon, isDanger: true, run: () => undefined }]
];

const PointerActionMenuExample: React.FC = () => {
	const [at, setAt] = React.useState<React.ComponentProps<typeof PointerMenu>['at']>(null);
	return (
		<>
			<div
				onContextMenu={(event) => {
					event.preventDefault();
					setAt({ x: event.clientX, y: event.clientY, owner: event.currentTarget });
				}}
				className="border-separator-strong text-subtle flex h-16 w-56 items-center justify-center rounded border border-dashed text-sm"
			>
				Right-click a row here
			</div>
			<PointerActionMenu
				label="Row actions"
				groups={ACTIONS}
				at={at}
				onClose={() => setAt(null)}
				className="w-(--w-menu-sm)"
			/>
		</>
	);
};

const MenuRows: React.FC = () => {
	const [isFavorite, setIsFavorite] = React.useState(true);
	const [isFullWidth, setIsFullWidth] = React.useState(false);
	const [layout, setLayout] = React.useState('table');
	return (
		<>
			<MenuGroup>
				<MenuLabel>Page</MenuLabel>
				<MenuItem>
					<FilePlusIcon />
					New page
					<MenuShortcut>⌘N</MenuShortcut>
				</MenuItem>
				<MenuItem>
					<LinkIcon />
					Copy link
					<MenuShortcut>⌘L</MenuShortcut>
				</MenuItem>
				<MenuItem isDisabled>
					<PencilIcon />
					Rename
				</MenuItem>
			</MenuGroup>
			<MenuSeparator />
			<MenuItem>
				<TypeIcon />
				Font
				<MenuTrailing>Default</MenuTrailing>
			</MenuItem>
			<MenuSwitchItem checked={isFullWidth} onCheckedChange={setIsFullWidth} closeOnClick={false}>
				Full width
			</MenuSwitchItem>
			<MenuCheckboxItem checked={isFavorite} onCheckedChange={setIsFavorite} closeOnClick={false}>
				<StarIcon />
				Favorite
			</MenuCheckboxItem>
			<MenuSubmenu>
				<MenuSubTrigger value="Table">Layout</MenuSubTrigger>
				<MenuSubContent>
					<MenuRadioGroup value={layout} onValueChange={setLayout}>
						<MenuRadioItem value="table">Table</MenuRadioItem>
						<MenuRadioItem value="board">Board</MenuRadioItem>
						<MenuRadioItem value="list">List</MenuRadioItem>
					</MenuRadioGroup>
				</MenuSubContent>
			</MenuSubmenu>
			<MenuItem>
				<CopyIcon />
				Duplicate
				<MenuShortcut>⌘D</MenuShortcut>
			</MenuItem>
			<MenuSeparator />
			<MenuItem intent="error">
				<Trash2Icon />
				Move to Trash
			</MenuItem>
		</>
	);
};

const PointerMenuExample: React.FC = () => {
	const [at, setAt] = React.useState<React.ComponentProps<typeof PointerMenu>['at']>(null);
	return (
		<>
			<div
				onContextMenu={(event) => {
					event.preventDefault();
					setAt({ x: event.clientX, y: event.clientY, owner: event.currentTarget });
				}}
				className="border-separator-strong text-subtle flex h-16 w-56 items-center justify-center rounded border border-dashed text-sm"
			>
				Right-click a row here
			</div>
			<PointerMenu at={at} onClose={() => setAt(null)} className="w-(--w-menu)">
				<MenuItem onClick={() => setAt(null)}>
					<CopyIcon />
					Duplicate
				</MenuItem>
				<MenuItem intent="error" onClick={() => setAt(null)}>
					<Trash2Icon />
					Move to Trash
				</MenuItem>
			</PointerMenu>
		</>
	);
};

// A pinned menu stays under its trigger as the page scrolls, rather than flipping over it
const PINNED = { side: 'none', align: 'none', fallbackAxisSide: 'none' } as const;
