import React from 'react';
import {
	Button,
	Card,
	ChevronDownIcon,
	CopyIcon,
	EllipsisIcon,
	FileTextIcon,
	IconButton,
	Kbd,
	Menu,
	MenuContent,
	MenuItem,
	MenuRadioGroup,
	MenuRadioItem,
	MenuSeparator,
	MenuSubContent,
	MenuSubmenu,
	MenuSubTrigger,
	MenuTrigger,
	NavButton,
	PanelLeftIcon,
	PlusIcon,
	Region,
	SaveIcon,
	SearchFieldButton,
	SearchList,
	SegmentedControl,
	SettingRow,
	SettingsGroup,
	SidebarRow,
	SidebarSection,
	Switch,
	Tab,
	TabTrack,
	ToolbarCapsule,
	Trash2Icon,
	TreeRow,
	WindowHeader,
	type TSearchListItem
} from '@/components';
import { PAGE_FRAME_WIDTHS, PageFrame } from '@/ui';
import { IconGlyph, PageIcon } from '../../workspace';
import type { TCategoryContent } from '../categories';
import { Pinned, pinned, Row, Section } from '../kit/Section';
import { KiokuColors } from './KiokuColors';

/**
 * The library's parts together as the window ships them, so a change to one part is judged in its company rather than
 * alone: each example says in its props line the parts and the region it is built from, by their names in code
 */
const Composites: React.FC = () => (
	<>
		<Section
			title="A menu with a submenu"
			doc="A menu as a view's ⋯ opens it, with a submenu open beside its row"
			props="Menu › MenuContent › MenuSubmenu › MenuSubTrigger › MenuSubContent · MenuRadioItem · density-popup"
		>
			<Row
				label="Pinned open"
				rule="The submenu's first row level with its row, which keeps its highlight while the submenu is open; both on the popup's 24 rows"
				isWide
			>
				<Pinned className="h-36">
					<Menu open opener="trigger" modal={false}>
						<MenuTrigger render={<Button variant="ghost" data-popup-open="" />}>
							View options
							<ChevronDownIcon />
						</MenuTrigger>
						<MenuContent collisionAvoidance={PINNED} className="w-(--w-menu)">
							<MenuItem>
								<CopyIcon />
								Duplicate view
							</MenuItem>
							<MenuSubmenu open>
								<MenuSubTrigger value="Table">Layout</MenuSubTrigger>
								<MenuSubContent>
									<MenuRadioGroup value="table">
										<MenuRadioItem value="table">Table</MenuRadioItem>
										<MenuRadioItem value="board">Board</MenuRadioItem>
										<MenuRadioItem value="list">List</MenuRadioItem>
									</MenuRadioGroup>
								</MenuSubContent>
							</MenuSubmenu>
							<MenuSeparator />
							<MenuItem intent="error">
								<Trash2Icon />
								Delete view
							</MenuItem>
						</MenuContent>
					</Menu>
				</Pinned>
			</Row>
		</Section>
		<Section
			title="A picker under its cell"
			doc="A select cell's options as Notion's: the cell it opens from, then the searchable list on a popup's surface"
			props="SearchList on a popup's surface · density-popup"
		>
			<Row
				label="Open"
				rule="The chosen option checked and nothing highlighted until the pointer or the keys put it there; a filter field without a ring"
				isWide
			>
				<div className="flex flex-col gap-1">
					<span className="border-separator text-base-content flex h-(--content-table-row) w-56 items-center rounded-(--radius-inner) border-[0.5px] px-2 text-(length:--content-table)">
						In progress
					</span>
					<Region
						density="popup"
						className="bg-overlay border-separator shadow-overlay flex h-56 w-(--w-menu) flex-col rounded-(--radius-overlay) border-[0.5px]"
					>
						<PickerList />
					</Region>
				</div>
			</Row>
		</Section>
		<Section
			title="A bar"
			doc="A tab's top bar: navigation on a capsule, the crumbs, the page's own tabs and its actions, every plate at the bar's 28"
			props="WindowHeader · ToolbarCapsule · IconButton size: large · TabTrack › Tab · density-bar"
		>
			<Row
				label="A page's bar"
				rule="One height across the bar; a hovered button's fill sits inside its capsule, as macOS 27's grouped items"
				isWide
			>
				<Card className="w-full">
					<WindowHeader
						isDragRegion={false}
						className="gap-1 px-2"
						leading={
							<ToolbarCapsule aria-label="Navigation">
								<IconButton label="Hide sidebar" size="large">
									<PanelLeftIcon />
								</IconButton>
								<NavButton label="Back" className="control-large" {...pinned('hover')} />
								<NavButton
									direction="forward"
									label="Forward"
									className="control-large"
									isDisabled
								/>
							</ToolbarCapsule>
						}
						trailing={
							<ToolbarCapsule aria-label="Page">
								<IconButton label="Copy link" size="large">
									<CopyIcon />
								</IconButton>
								<IconButton label="Page actions" size="large">
									<EllipsisIcon />
								</IconButton>
							</ToolbarCapsule>
						}
					>
						<span className="text-muted shrink-0 px-1 text-sm">Projects</span>
						<span className="text-faint text-sm">/</span>
						<span className="text-base-content min-w-0 flex-1 truncate px-1 text-sm">
							Field notes
						</span>
						<TabTrack>
							<Tab size="large" isCurrent>
								Page
							</Tab>
							<Tab size="large">Markdown</Tab>
						</TabTrack>
					</WindowHeader>
				</Card>
			</Row>
		</Section>
		<Section
			title="A sidebar"
			doc="The window's left column at each of the Mac's sidebar sizes, which System Settings › Appearance sets for every native sidebar"
			props="data-sidebar-size: small | medium | large · SearchFieldButton · SidebarSection · TreeRow · SidebarRow · density-sidebar"
		>
			<Row
				label="Small, Medium, Large"
				rule="Rows 24, 32 and 40 with 11, 13 and 15pt labels and 16, 18 and 20px icons, emoji at an icon's ink; the section bands and the selection's inset stay one size"
				isWide
			>
				<div className="flex flex-wrap items-start gap-3">
					{SIDEBAR_SIZES.map((size) => (
						<Region
							key={size}
							density="sidebar"
							data-sidebar-size={size}
							aria-label={size}
							className="bg-base-300 flex w-52 flex-col rounded p-2.5"
						>
							<SearchFieldButton trailing={<Kbd className="text-faint">⌘K</Kbd>}>
								Search
							</SearchFieldButton>
							<SidebarSection
								label="Private"
								action={
									<IconButton label="New page" size="small">
										<PlusIcon />
									</IconButton>
								}
							/>
							<TreeRow icon={<FileTextIcon />} isExpanded={false} expandLabel="Show pages inside">
								<span className="label-fade flex-1">Reading list</span>
							</TreeRow>
							<TreeRow
								isCurrent
								icon={
									<span className="icon-glyph size-(--icon-sidebar)">
										<span>🌱</span>
									</span>
								}
							>
								<span className="label-fade flex-1">Garden</span>
							</TreeRow>
							<SidebarSection label="Changes" count={2} />
							<SidebarRow>
								<SaveIcon className="text-primary-ink" />
								<span className="label-fade flex-1">Save version</span>
								<Kbd className="text-faint text-(length:--row-text)">⌘S</Kbd>
							</SidebarRow>
						</Region>
					))}
				</div>
			</Row>
		</Section>
		<Section
			title="A pane"
			doc="Settings, Home and a review: a pane's bar, then grouped rows of regular controls on the pane"
			props="WindowHeader · SettingsGroup › SettingRow · Switch · SegmentedControl · Button · density-pane"
		>
			<Row label="General" rule="Labels on the left, controls at the end, one row height" isWide>
				<Card className="w-full">
					<WindowHeader isDragRegion={false} className="px-4">
						<span className="text-base-content text-sm">General</span>
					</WindowHeader>
					<Region density="pane" className="p-4">
						<SettingsGroup title="Appearance">
							<SettingRow label="Theme">
								<SegmentedControl
									variant="form"
									value="system"
									onValueChange={() => undefined}
									options={THEMES}
								/>
							</SettingRow>
							<SettingRow label="Full width by default" description="New pages span the window">
								<Switch checked onCheckedChange={() => undefined} />
							</SettingRow>
							<SettingRow label="Workspace">
								<Button>Reveal in Finder</Button>
							</SettingRow>
						</SettingsGroup>
					</Region>
				</Card>
			</Row>
		</Section>
		<Section
			title="A page"
			doc="A page's text as ratios of one body size, in Notion's column at that ratio, under its pane's bar"
			props="PageFrame width: page · --content-* · density-page"
		>
			<Row
				label="Body and headings"
				rule="Title, H1, H2 and H3 at 2.125, 1.75, 1.4 and 1.2 of the 15px body; the bar's chrome at 13 above it"
				isWide
			>
				<Card className="w-full">
					<WindowHeader isDragRegion={false} className="px-4">
						<span className="text-base-content text-sm">Field notes</span>
					</WindowHeader>
					<Region density="page" className="@container">
						<PageFrame width="page" className="flex flex-col gap-2 py-6!">
							<h1 className="text-(length:--content-title) leading-tight font-bold">Field notes</h1>
							<p className="text-(length:--content-body) leading-(--content-lead)">
								Notes from the garden, kept as plain Markdown beside the pages they link.
							</p>
							<h2 className="mt-3 text-(length:--content-h1) leading-tight font-semibold">
								Spring
							</h2>
							<h3 className="mt-2 text-(length:--content-h2) leading-tight font-semibold">Beds</h3>
							<h4 className="mt-1 text-(length:--content-h3) leading-tight font-semibold">Seeds</h4>
							<p className="text-(length:--content-body) leading-(--content-lead)">
								Sow the peas once the soil is dry enough to crumble.
							</p>
						</PageFrame>
					</Region>
				</Card>
			</Row>
		</Section>
		<Section
			title="PageFrame"
			doc="The centered column a page or database sits in, with 48px of padding"
		>
			{PAGE_FRAME_WIDTHS.map((width) => (
				<Row key={width} label={width} rule={FRAME_RULES[width]} isWide>
					<div className="bg-base-300 @container w-full overflow-hidden rounded">
						<PageFrame width={width} className="py-2!">
							<div className="bg-primary/20 h-4 rounded-(--radius-inner)" />
						</PageFrame>
					</div>
				</Row>
			))}
		</Section>
		<Section
			title="Page icons"
			doc="A page's emoji or image, or its kind's glyph, sized by where it sits so it matches the icons beside it"
		>
			<Row
				label="Emoji"
				rule="inline, row (a crumb and a tab too), link, title and header; an emoji reads as big as a Lucide icon of its box"
			>
				{GLYPH_SIZES.map((size) => (
					<IconGlyph
						key={size}
						icon={{ value: '🌱', isFile: false }}
						owner="Garden.md"
						size={size}
					/>
				))}
			</Row>
			<Row label="Without an icon" rule="The kind's faint glyph: a page, a database, a folder">
				<PageIcon path="design-preview/Page.md" kind="page" />
				<PageIcon path="design-preview/Tasks" kind="database" />
				<PageIcon path="design-preview/Notes" kind="folder" />
			</Row>
		</Section>
		<KiokuColors />
	</>
);

const PickerList: React.FC = () => {
	const [query, setQuery] = React.useState('');
	return (
		<SearchList
			items={STATUSES}
			query={query}
			onQueryChange={setQuery}
			onSelect={() => undefined}
			hint="Select an option or create one"
			placeholder="Search for an option…"
		/>
	);
};

const STATUSES: TSearchListItem<string>[] = [
	{ value: 'todo', label: 'Not started', group: 'To-do' },
	{ value: 'doing', label: 'In progress', group: 'In progress', isChecked: true },
	{ value: 'done', label: 'Done', group: 'Complete' }
];

const SIDEBAR_SIZES = ['small', 'medium', 'large'] as const;

const GLYPH_SIZES = ['inline', 'row', 'link', 'title', 'header'] as const;

const FRAME_RULES: Record<(typeof PAGE_FRAME_WIDTHS)[number], string> = {
	page: "Notion's column at the body's ratio, 754px at a 15px body, about 70 characters a line",
	wide: 'A page that holds tables, and this page',
	full: 'The whole panel with even padding, for a full-width database'
};

const THEMES = [
	{ value: 'light', label: 'Light' },
	{ value: 'dark', label: 'Dark' },
	{ value: 'system', label: 'System' }
] as const;

// A pinned menu stays under its trigger as the page scrolls, rather than flipping over it
const PINNED = { side: 'none', align: 'none', fallbackAxisSide: 'none' } as const;

export const COMPOSITES: TCategoryContent = {
	Examples: Composites,
	covers: []
};
