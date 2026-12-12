import React from 'react';
import {
	ActionRow,
	Avatar,
	Badge,
	BoldIcon,
	Button,
	CaptionsIcon,
	Card,
	CARD_VARIANTS,
	Checkbox,
	ChevronsRightIcon,
	CloudCheckIcon,
	cn,
	CompassIcon,
	ContentRow,
	CopyIcon,
	DENSITIES,
	EllipsisIcon,
	FilePlusIcon,
	FileTextIcon,
	FloatingBar,
	FloatingBarHost,
	FloatingBarLead,
	FolderOpenIcon,
	HistoryIcon,
	IconButton,
	InfoIcon,
	Input,
	ItalicIcon,
	ListIcon,
	PanelRightIcon,
	PencilIcon,
	PlusIcon,
	Region,
	ResizeRail,
	RotateCcwIcon,
	SearchIcon,
	SegmentedControl,
	Select,
	SettingLinkRow,
	SettingRow,
	SettingsGroup,
	SettingsHeader,
	SidebarRow,
	SidebarSection,
	SquareKanbanIcon,
	Switch,
	Tab,
	TAB_SIZES,
	Table2Icon,
	TableOfContentsIcon,
	TabTrack,
	Tile,
	Toolbar,
	TOOLBAR_MENU_BUTTON_SIZES,
	ToolbarButton,
	ToolbarMenuButton,
	ToolbarSeparator,
	Trash2Icon,
	TreeRow,
	UnderlineIcon,
	WINDOW_TAB,
	WindowHeader
} from '@/components';
import type { TCategoryContent } from '../categories';
import { pinned, Row, Section, States } from '../kit/Section';

const Layout: React.FC = () => (
	<>
		<Section
			title="Card"
			doc="A raised surface; its hairline shows in dark only, where a shadow can't"
		>
			{CARD_VARIANTS.map((variant) => (
				<Row key={variant} label={variant} rule={CARD_RULES[variant]}>
					<Card
						variant={variant}
						className={cn('w-40 justify-center px-3 text-sm', variant !== 'rows' && 'h-16')}
					>
						{variant === 'rows' ? (
							<>
								<span className="py-1">Row</span>
								<span className="py-1">Row</span>
							</>
						) : (
							variant
						)}
					</Card>
				</Row>
			))}
		</Section>
		<Section
			title="ActionRow"
			doc="A way to start, as a row of Xcode's welcome window: the New tab's New page, Search and Import"
			props="icon, title, detail, shortcut · and a button's"
		>
			<Row
				label="Rows"
				rule="An icon on a small plate, the title in the text's color and a quiet line on what it does; the whole row one ghost button, its plates in line with what sits above"
			>
				<div className="flex w-(--w-action-rows) flex-col gap-0.5">
					<ActionRow icon={PlusIcon} title="New workspace…" detail="Start in an empty folder" />
					<ActionRow
						icon={FolderOpenIcon}
						title="Open folder…"
						detail="Use a folder of Markdown files"
					/>
					<ActionRow
						icon={CompassIcon}
						title="Take the tour"
						detail="Try Kioku in a sample workspace"
					/>
				</div>
			</Row>
			<Row
				label="Shortcut"
				rule="A way to start that has a key, such as the New tab's New page and Search, says it at the row's end in the faint tone, as a menu's row does"
			>
				<div className="flex w-(--w-action-rows) flex-col gap-0.5">
					<ActionRow
						icon={FilePlusIcon}
						title="New page"
						detail="Start a page in this tab"
						shortcut="⌘N"
					/>
					<ActionRow
						icon={SearchIcon}
						title="Search"
						detail="Find a page by its title or text"
						shortcut="⌘K"
					/>
				</div>
			</Row>
			<Row
				label="States"
				rule="Hover and press are the gray of every button; focus rings it from the keyboard"
			>
				<States states={['rest', 'hover', 'pressed', 'focus']}>
					{(pin) => (
						<ActionRow
							{...pin}
							icon={PlusIcon}
							title="New workspace…"
							detail="Start in an empty folder"
							className="w-56"
						/>
					)}
				</States>
			</Row>
		</Section>
		<Section
			title="Tile"
			doc="A thing to open in a grid, as Home's workspaces and recent pages: a preview drawn from it, its name, then where and when"
			props="hasPreview · preview, leading, title, badge, meta, actions"
		>
			{([true, false] as const).map((hasPreview) => (
				<Row
					key={String(hasPreview)}
					label={hasPreview ? 'With preview' : 'Without'}
					rule={TILE_PREVIEW_RULES[hasPreview ? 'true' : 'false']}
				>
					<Tile
						hasPreview={hasPreview}
						className="w-(--w-card-sm)"
						preview={<span className="bg-base-200 m-3 mb-0 flex-1 rounded-t-(--radius-inner)" />}
						leading={<FileTextIcon className="text-faint size-icon-sm shrink-0" />}
						title="Field notes"
						meta={['Notes / Garden', 'Edited 5 min ago']}
						actions={
							<IconButton label="More actions" size="regular" variant="default">
								<EllipsisIcon />
							</IconButton>
						}
					/>
				</Row>
			))}
			<Row
				label="Menu open"
				rule="The card its right-click menu belongs to draws the accent ring inside its own edge, as a sidebar row does"
			>
				<div {...pinned('menu open')} className="rounded-(--radius-card)">
					<Tile
						hasPreview={false}
						className="w-(--w-card-sm)"
						title="Field notes"
						meta={['Notes / Garden']}
					/>
				</div>
			</Row>
		</Section>
		<Section
			title="ContentRow"
			doc="A row of a page's or a pane's content that is one target: a list layout's page, a group's heading, a template, + New"
			props="render, className"
		>
			<Row
				label="Rows"
				rule="The place's row, 32 in a page or a pane, flush with the column, the hover fill at a control's corner"
			>
				<Region density="page" className="flex w-64 flex-col">
					<ContentRow>
						<FileTextIcon className="text-faint size-icon-row" />
						<span className="text-base-content flex-1 text-sm font-medium">Field notes</span>
					</ContentRow>
					<ContentRow data-pin="hover">
						<FileTextIcon className="text-faint size-icon-row" />
						<span className="text-base-content flex-1 text-sm font-medium">Garden</span>
					</ContentRow>
					<ContentRow className="text-faint gap-1.5 text-sm">
						<PlusIcon className="size-icon-sm" />
						New page
					</ContentRow>
				</Region>
			</Row>
		</Section>
		<Section
			title="Region"
			doc="Size follows place: the part that frames a place sets how big the controls, fields and rows in it are, and the parts read it. Frames set their own; Region names a place no frame of the library's is around"
			props="density, render, className"
		>
			{DENSITIES.map((density) => (
				<Row key={density} label={density} rule={DENSITY_RULES[density]}>
					<Region density={density} className="flex items-center gap-2">
						<Button>Save version</Button>
						<IconButton label="New page">
							<PlusIcon />
						</IconButton>
						<Input placeholder="Search" className="w-32" />
						{density === 'bar' ? null : (
							<SidebarRow className="w-32">
								<FileTextIcon />
								Field notes
							</SidebarRow>
						)}
						{density === 'bar' ? null : (
							<SidebarRow className="w-32">
								<span className="icon-glyph size-(--row-icon)">
									<span>🌱</span>
								</span>
								Garden
							</SidebarRow>
						)}
					</Region>
				</Row>
			))}
		</Section>
		<Section
			title="WindowHeader"
			doc="The one bar at the top of every pane, 44px: a tab's page, Settings, a review, the side and center peek and the page panel; its buttons are a toolbar's, large with 18px icons and no bezel"
			props="leading, children, trailing, isDragRegion, className"
		>
			<Row
				label="Crumbs and actions"
				rule="Leading for a toggle, children are the crumbs, trailing the page's actions; empty space drags the window"
				isWide
			>
				<Card className="w-full">
					<WindowHeader
						className="pl-4"
						trailing={
							<IconButton label="Page actions" size="large">
								<EllipsisIcon />
							</IconButton>
						}
					>
						<span className="text-muted px-1 text-sm">Projects</span>
						<span className="text-faint text-sm">/</span>
						<span className="text-base-content px-1 text-sm">Field notes</span>
					</WindowHeader>
				</Card>
			</Row>
			<Row
				label="A side surface's bar"
				rule="The peek's and the page panel's: close first, then the surface's own controls, such as the panel's tabs"
				isWide
			>
				<Card className="w-full">
					<WindowHeader
						className="gap-0.5"
						leading={
							<IconButton label="Close" size="large">
								<ChevronsRightIcon />
							</IconButton>
						}
					>
						<Tab size="large" isCurrent>
							<InfoIcon />
							Info
						</Tab>
						<Tab size="large">
							<TableOfContentsIcon />
							Contents
						</Tab>
					</WindowHeader>
				</Card>
			</Row>
			<Row
				label="States"
				rule="A bar's icon buttons and labeled buttons alike, as macOS's toolbar items: the hover fill, pressed, the ring on keyboard focus, selected for the open panel's button, disabled"
				isWide
			>
				<States>
					{(pin) => (
						<Card>
							<WindowHeader isDragRegion={false} className="gap-0.5">
								<IconButton label="Close" size="large" {...pin}>
									<ChevronsRightIcon />
								</IconButton>
								<Button variant="ghost" size="large" {...pin}>
									<HistoryIcon />
									History
								</Button>
							</WindowHeader>
						</Card>
					)}
				</States>
			</Row>
		</Section>
		<Section
			title="Sidebar"
			doc="The window's left column, macOS's source list: sections of rows at the Mac's sidebar size, 32px at Medium, on the window background, 10px in from its edges; Composites shows all three sizes"
			props="SidebarRow isCurrent, isCurrentWithin, render · TreeRow depth, icon, isExpanded, onExpandedChange, expandLabel, status, actions · SidebarSection label, count, action, badge, isOpen, onToggle"
		>
			<Row
				label="Rows"
				rule="At Medium 32px, 13/400 in the label color, 18px icons; a section's heading 11/14 semibold on a 32px band at every size; a tree's rows indent 12px a level and show their triangle and actions under the pointer"
				isWide
			>
				<SidebarExample />
			</Row>
			<Row
				label="States"
				rule="Under the pointer a light fill, half the selection, so it never reads as a second one; the selection for the open page, half as strong while the window is in the background; pressed, the selection it takes; the inner ring on keyboard focus; the accent ring while its context menu is open"
			>
				<div className="bg-base-300 rounded p-2.5">
					<States states={['rest', 'hover', 'pressed', 'focus', 'menu open']}>
						{(pin) => (
							<SidebarRow {...pin} className="w-44">
								<FileTextIcon />
								Reading list
							</SidebarRow>
						)}
					</States>
				</div>
				<div className="bg-base-300 rounded p-2.5">
					<States states={['current']}>
						{() => (
							<SidebarRow isCurrent className="w-44">
								<FileTextIcon />
								Reading list
							</SidebarRow>
						)}
					</States>
				</div>
			</Row>
			<Row
				label="Holding the current one"
				rule="A row whose child is the open one, such as Components while one of its parts shows, draws no fill, hovered or not, so the set has one current row"
			>
				<div className="bg-base-300 flex w-64 flex-col rounded p-2.5">
					<SidebarRow isCurrentWithin data-pin="hover">
						<FileTextIcon />
						Components
					</SidebarRow>
					<SidebarRow isCurrent className="pl-7">
						<FileTextIcon />
						Foundations
					</SidebarRow>
				</div>
			</Row>
			<Row
				label="Hover beside the selection"
				rule="A hovered row next to the open page's stays a clear step lighter, with 1px clear between their fills"
			>
				<div className="bg-base-300 flex w-64 flex-col rounded p-2.5">
					<SidebarRow isCurrent>
						<FileTextIcon />
						Garden plan
					</SidebarRow>
					<SidebarRow data-pin="hover">
						<FileTextIcon />
						Reading list
					</SidebarRow>
				</div>
			</Row>
			<Row
				label="Long label"
				rule="A label that runs out of room fades over its last 24px, label-fade, as a window tab's does, rather than ending in … or a cut letter"
			>
				<div className="bg-base-300 flex w-52 flex-col rounded p-2.5">
					<SidebarRow isCurrent>
						<FileTextIcon />
						<span className="label-fade flex-1">Reading list for the long winter evenings</span>
					</SidebarRow>
					<SidebarRow>
						<FileTextIcon />
						<span className="label-fade flex-1">Garden plan and the seeds to order in spring</span>
					</SidebarRow>
				</div>
			</Row>
			<Row
				label="ResizeRail"
				rule="Unseen until hovered; drag or Tab and the arrow keys resize in 16px steps"
			>
				<RailExample />
			</Row>
		</Section>
		<Section
			title="Tab"
			doc="One look for choosing among a few, a track with the current option raised: every row of tabs that switches what a pane shows, the page panel's Info and Contents, the sidebar's modes, Page and Markdown, a picker's Emoji and Upload, and the window's own tabs. A database's views keep Notion's text tabs. A choice of value is a SegmentedControl, on the same track."
			props="isCurrent · variant: default | text · size: regular | large · and a button's; TabTrack holds them, tabVariants for a view's tab with its own element, WINDOW_TAB for the window's tabs"
		>
			{TAB_SIZES.map((size) => (
				<Row key={size} label={size} rule={TAB_SIZE_RULES[size]}>
					<TabTrack className={size === 'large' ? 'control-large' : 'control-regular'}>
						<Tab isCurrent>
							<Table2Icon />
							Table
						</Tab>
						<Tab>
							<SquareKanbanIcon />
							Board
						</Tab>
						<Tab>
							<ListIcon />
							List
						</Tab>
					</TabTrack>
				</Row>
			))}
			<Row
				label="States"
				rule="The current tab raised on its own fill with a plate's shadow and the label color; the others the secondary label, under the pointer a plate half the current one's fill, pressed the hover fill, the inner ring on keyboard focus"
			>
				<TabTrack>
					<States states={['rest', 'hover', 'pressed', 'focus', 'current']}>
						{(pin) => <Tab {...pin}>Board</Tab>}
					</States>
				</TabTrack>
			</Row>
			<Row
				label="text"
				rule="A database's views, Notion's text tabs: page content rather than chrome, many and scrolling, the current one on the selected fill"
			>
				<div className="flex items-center gap-0.5">
					<Tab variant="text" isCurrent>
						<Table2Icon />
						Table
					</Tab>
					<Tab variant="text">
						<SquareKanbanIcon />
						Board
					</Tab>
				</div>
			</Row>
			<Row
				label="Window tabs"
				rule="The tab band's own, Safari 27's without glass, on the band's track with New tab: the current tab raised in medium weight, the others in the secondary tone with the half fill under the pointer; the accent ring while the context menu is open"
			>
				<div className="bg-base-300 density-bar rounded p-1.5">
					<TabTrack>
						<States states={['rest', 'hover', 'current', 'menu open']}>
							{(pin) => (
								<div {...pin} className={cn(WINDOW_TAB, 'h-full w-32 justify-start')}>
									<FileTextIcon className="size-icon-row" />
									Garden plan
								</div>
							)}
						</States>
					</TabTrack>
				</div>
			</Row>
		</Section>
		<Section
			title="Toolbar"
			doc="The one bar of tools: over selected text, in a block's corner, beside a change or floating at a page's foot, its place the only difference; 28 high, the regular control's 24px plates inset 2px, where the window's bars take the large one"
			props="variant: default, block, card, bare"
		>
			<Row
				label="Over selected text"
				rule="A menu button for Turn into, then 16px glyphs in the text's color, an applied mark selected, groups split by hairlines; a rounded rectangle concentric with the plates, Notion's shape"
			>
				<Toolbar aria-label="Format text">
					<ToolbarMenuButton>Text</ToolbarMenuButton>
					<ToolbarSeparator />
					<ToolbarButton label="Bold" shortcut="⌘B" isCurrent>
						<BoldIcon />
					</ToolbarButton>
					<ToolbarButton label="Italic" shortcut="⌘I">
						<ItalicIcon />
					</ToolbarButton>
					<ToolbarButton label="Underline" shortcut="⌘U">
						<UnderlineIcon />
					</ToolbarButton>
				</Toolbar>
			</Row>
			<Row
				label="Keys"
				rule="One Tab stop: ← and → move among its buttons, round from the last to the first, past the hairlines; a disabled one stays in reach, dimmed, as a toolbar's items are"
			>
				<Toolbar aria-label="Format text, one disabled">
					<ToolbarMenuButton>Text</ToolbarMenuButton>
					<ToolbarSeparator />
					<ToolbarButton label="Bold" shortcut="⌘B">
						<BoldIcon />
					</ToolbarButton>
					<ToolbarButton label="Italic" shortcut="⌘I" isDisabled>
						<ItalicIcon />
					</ToolbarButton>
					<ToolbarButton label="Underline" shortcut="⌘U">
						<UnderlineIcon />
					</ToolbarButton>
				</Toolbar>
			</Row>
			<Row
				label="Over a block"
				rule="A hovered block's tools, an image's or an embed's: 14px glyphs in the secondary tone, as Notion's, with no hairlines, ⋯ for the block menu last"
			>
				<Toolbar variant="block" aria-label="Block tools">
					<ToolbarButton label="Caption">
						<CaptionsIcon />
					</ToolbarButton>
					<ToolbarButton label="More actions">
						<EllipsisIcon />
					</ToolbarButton>
				</Toolbar>
			</Row>
			<Row
				label="On a card"
				rule="A database's card or list line under the pointer: a block's tools in a bar a control high, so it fits either"
			>
				<Toolbar variant="card" aria-label="Card tools">
					<ToolbarButton label="Rename">
						<PencilIcon />
					</ToolbarButton>
					<ToolbarButton label="More">
						<EllipsisIcon />
					</ToolbarButton>
				</Toolbar>
			</Row>
			<Row
				label="Over code"
				rule="Code's tools: the same bar, the ⌄ button's label in the secondary tone too"
			>
				<Toolbar variant="block" aria-label="Block tools">
					<ToolbarMenuButton>Python</ToolbarMenuButton>
					<ToolbarButton label="Copy code">
						<CopyIcon />
					</ToolbarButton>
					<ToolbarButton label="More actions">
						<EllipsisIcon />
					</ToolbarButton>
				</Toolbar>
			</Row>
			<Row
				label="Bare, on a line of its own"
				rule="A file row's tools, with nothing under them: a block's without the plate"
			>
				<Toolbar variant="bare" aria-label="Block tools">
					<ToolbarMenuButton>Python</ToolbarMenuButton>
					<ToolbarButton label="Copy code">
						<CopyIcon />
					</ToolbarButton>
					<ToolbarButton label="More actions">
						<EllipsisIcon />
					</ToolbarButton>
				</Toolbar>
			</Row>
			{TOOLBAR_MENU_BUTTON_SIZES.map((size) => (
				<Row key={size} label={`Menu button, ${size}`} rule={TOOLBAR_MENU_BUTTON_RULES[size]}>
					<States states={['rest', 'hover', 'pressed', 'focus', 'menu open']}>
						{(state) => (
							<ToolbarMenuButton size={size} {...state}>
								{size === 'large' ? (
									<PanelRightIcon className="text-muted size-icon-bar" />
								) : (
									'Text'
								)}
							</ToolbarMenuButton>
						)}
					</States>
				</Row>
			))}
		</Section>
		<Section
			title="FloatingBar"
			doc="The toolbar placed at the bottom center of the page, for a mode or a selection; the most pressing shows"
		>
			<Row
				label="Selection"
				rule="The toolbar on its plate: what is going on, quiet, at most three ghost actions with 13px labels in the text's color, the one filled action that finishes, then ×"
				isWide
			>
				<FloatingBarHost className="bg-base-100 border-separator h-24 w-full rounded-(--radius-card) border-[0.5px]">
					<FloatingBar
						label="Selected pages"
						priority={2}
						onClose={() => undefined}
						closeLabel="Clear selection"
					>
						<FloatingBarLead>2 selected</FloatingBarLead>
						<Button variant="ghost">
							<ListIcon />
							Edit property
						</Button>
						<Button variant="ghost">
							<Trash2Icon />
							Move to Trash
						</Button>
					</FloatingBar>
				</FloatingBarHost>
			</Row>
			<Row label="Waiting for a choice" rule="No ×: it stays until the choice is made" isWide>
				<FloatingBarHost className="bg-base-100 border-separator h-24 w-full rounded-(--radius-card) border-[0.5px]">
					<FloatingBar label="Version" priority={3}>
						<FloatingBarLead>
							<HistoryIcon className="text-faint size-icon-base" />
							Version of Dec 2
						</FloatingBarLead>
						<Button intent="primary">
							<RotateCcwIcon />
							Restore version
						</Button>
					</FloatingBar>
				</FloatingBarHost>
			</Row>
		</Section>
		<Section
			title="SettingsHeader and SettingsGroup"
			doc="A Settings pane, System Settings': the pane's title in its bar, then its settings in groups, a noun over a borderless card of rows in a 640px column"
			props="SettingsGroup title, description · SettingsHeader title, description, children"
		>
			<Row
				label="SettingsHeader"
				rule="A documentation page's title and one line, such as this page's categories; a settings pane has none, its title is the bar's"
				isWide
			>
				<SettingsHeader title="General" description="How Kioku starts and behaves on this Mac" />
			</Row>
			<Row
				label="SettingsGroup"
				rule="Its heading 13/16 bold 8px above the card; the card on the group fill, radius 10, no border; rows at least 38px, hairlines inset 10px; groups 24px apart"
				isWide
			>
				<div className="flex w-full flex-col gap-6">
					<SettingsGroup title="Appearance">
						<SettingRow label="Wrap code" description="Long lines in code blocks wrap">
							<Switch aria-label="Wrap code" />
						</SettingRow>
						<SettingRow label="Load embeds">
							<Select<'auto' | 'click'>
								variant="ghost"
								label="Load embeds"
								value="auto"
								onValueChange={() => undefined}
								options={[
									{ value: 'auto', label: 'Automatically' },
									{ value: 'click', label: 'On click' }
								]}
							/>
						</SettingRow>
						<SettingRow label="Show the page panel">
							<Checkbox size="small" defaultChecked aria-label="Show the page panel" />
						</SettingRow>
					</SettingsGroup>
				</div>
			</Row>
		</Section>
		<Section
			title="SettingRow"
			doc="A row of a card of rows: what it sets and when it matters, and its control"
		>
			<SettingRow label="Smart quotes" description="On or off is a Switch, which acts at once">
				<Switch defaultChecked aria-label="Smart quotes" />
			</SettingRow>
			<SettingRow
				label="Theme"
				description="Two or three short words side by side, the one people flip"
			>
				<SegmentedControl<string>
					variant="form"
					value="system"
					onValueChange={() => undefined}
					options={[
						{ value: 'light', label: 'Light' },
						{ value: 'dark', label: 'Dark' },
						{ value: 'system', label: 'System' }
					]}
				/>
			</SettingRow>
			<SettingRow
				label="Open on start"
				description="A longer choice of one value opens over it, the chosen one under the pointer"
			>
				<Select
					label="Open on start"
					value="last"
					onValueChange={() => undefined}
					options={[
						{ value: 'last', label: 'Last workspace' },
						{ value: 'choose', label: 'Choose a workspace' }
					]}
				/>
			</SettingRow>
			<SettingRow
				label="Back up after each version"
				description="isDisabled: a setting that waits for another dims its name and line, its control off and disabled"
				isDisabled
			>
				<Switch isDisabled aria-label="Back up after each version" />
			</SettingRow>
			<SettingRow
				label="Help"
				help="help puts what a row does behind a ? beside its name, where lines under the names would crowd the card"
			>
				<Switch aria-label="Help" />
			</SettingRow>
			<SettingRow label="Folder" description="/Users/ada/Notes" isPath>
				<Button variant="outline" size="regular">
					Reveal in Finder
				</Button>
			</SettingRow>
			<SettingRow
				label="Stacked"
				description="isStacked puts a control below its text, for a field that needs the width"
				isStacked
			>
				<div className="bg-primary/20 h-(--field-h) max-w-80 rounded" />
			</SettingRow>
			<Row
				label="Narrow"
				rule="Where its card is too narrow for both, the control wraps under the text, never past the edge"
				isWide
			>
				<div className="w-(--w-popover) px-4">
					<SettingsGroup>
						<SettingRow label="Theme" description="Light, dark, or as macOS is set">
							<SegmentedControl<string>
								variant="form"
								value="system"
								onValueChange={() => undefined}
								options={[
									{ value: 'light', label: 'Light' },
									{ value: 'dark', label: 'Dark' },
									{ value: 'system', label: 'System' }
								]}
							/>
						</SettingRow>
					</SettingsGroup>
				</div>
			</Row>
			<Row
				label="SettingLinkRow"
				rule="A row that opens a page of its own, as System Settings' rows into a pane: one button, a leading mark, a line, a status and a chevron"
				isWide
			>
				<div className="w-full">
					<SettingsGroup>
						<SettingLinkRow
							label="Habits"
							description="A habit's days as a heatmap on a page"
							leading={<Avatar name="Habits" size="large" />}
							trailing={
								<Badge variant="tint" color="warning">
									Needs your OK
								</Badge>
							}
						/>
						<SettingLinkRow
							label="Weather"
							description="The weather now and the next days for a place"
							leading={<Avatar name="Weather" size="large" />}
							trailing={<span className="text-muted text-sm">On</span>}
						/>
					</SettingsGroup>
				</div>
			</Row>
		</Section>
	</>
);

const SidebarExample: React.FC = () => {
	const [isOpen, setIsOpen] = React.useState(true);
	const [isExpanded, setIsExpanded] = React.useState(true);
	return (
		<div className="bg-base-300 flex w-64 flex-col rounded p-2.5">
			<SidebarSection
				label="Private"
				isOpen={isOpen}
				onToggle={setIsOpen}
				action={
					<IconButton label="New page" size="small">
						<PlusIcon />
					</IconButton>
				}
			/>
			{isOpen ? (
				<div role="tree" aria-label="Private" className="flex flex-col">
					<TreeRow
						tabIndex={0}
						icon={<FileTextIcon />}
						isExpanded={isExpanded}
						onExpandedChange={setIsExpanded}
						expandLabel="Show pages inside"
						actions={
							<IconButton label="New page inside" size="small">
								<PlusIcon />
							</IconButton>
						}
					>
						<span className="label-fade flex-1">Reading list</span>
					</TreeRow>
					{isExpanded ? (
						<TreeRow
							depth={1}
							icon={<FileTextIcon />}
							status={<span className="bg-accent mr-1 size-1.5 rounded-full" />}
						>
							<span className="label-fade flex-1">A subpage, with a dot</span>
						</TreeRow>
					) : null}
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
				</div>
			) : null}
			<SidebarSection
				label="Changes"
				count={3}
				badge={<CloudCheckIcon className="text-faint size-icon-sm" />}
			/>
		</div>
	);
};

const RailExample: React.FC = () => {
	const [width, setWidth] = React.useState(160);
	return (
		<div className="bg-base-300 relative h-12 rounded" style={{ width }}>
			<span className="text-subtle flex h-full items-center px-3 text-xs">{width}px</span>
			<ResizeRail label="Resize example" size={width} min={120} max={280} onResize={setWidth} />
		</div>
	);
};

const CARD_RULES: Record<(typeof CARD_VARIANTS)[number], string> = {
	default: 'A card on the page or in a panel',
	panel: "The window's main panel, a step below cards, which holds a tab's page",
	ghost: "A card's shape without a fill, for a group that only needs the corners",
	rows: 'Rows divided by hairlines, as every group of settings'
};

const TILE_PREVIEW_RULES: Record<'true' | 'false', string> = {
	true: "A workspace's or a page's page in small, on one band at a small gallery card's height for every tile",
	false:
		'Only the name and its lines, where nothing of the thing would show; the actions keep clear of the title'
};

const TOOLBAR_MENU_BUTTON_RULES: Record<(typeof TOOLBAR_MENU_BUTTON_SIZES)[number], string> = {
	regular:
		"In a content toolbar: the current choice, then a 12px ⌄, such as Turn into's or code's language",
	large:
		"In a top bar, as tall as its 28px plates: an icon and the controls' 14px ⌄, such as the side peek's mode"
};

const TAB_SIZE_RULES: Record<(typeof TAB_SIZES)[number], string> = {
	regular: "Its place's in content, popovers and panes, a picker's Emoji and Upload: 24",
	large:
		"Its place's in a top bar, a capsule beside its 28px plates: Info and Contents, the sidebar's modes, Page and Markdown"
};

const DENSITY_RULES: Record<(typeof DENSITIES)[number], string> = {
	pane: 'Settings, Home, a review: regular controls, 26 fields, 32 rows at every sidebar size',
	page: "A page's chrome, at the interface size: as a pane, with the page's larger emoji",
	bar: "Every top bar and the tab band: the large controls' 28 with 18px glyphs, fields as tall",
	sidebar:
		"Controls, fields and rows at the Mac's sidebar size, 32 at Medium, so search and Save version read as rows; emoji at an icon's ink",
	panel: "The page panel's body: a pane's controls with the sidebar's rows",
	popup: 'Menus, popovers, selects, pickers and sheets: regular controls, 24 rows with 16px icons',
	palette:
		"⌘K and Move to: as a popup, with the query band's 48 field and the sidebar's Medium 32 rows"
};

export const LAYOUT: TCategoryContent = {
	Examples: Layout,
	covers: [
		Card,
		ActionRow,
		Tile,
		ContentRow,
		Region,
		WindowHeader,
		SidebarRow,
		SidebarSection,
		TreeRow,
		Tab,
		TabTrack,
		ResizeRail,
		FloatingBarHost,
		FloatingBar,
		FloatingBarLead,
		SettingRow,
		SettingLinkRow,
		SettingsGroup,
		SettingsHeader,
		Toolbar,
		ToolbarButton,
		ToolbarMenuButton,
		ToolbarSeparator
	]
};
