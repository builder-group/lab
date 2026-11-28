import {
	ArrowUpRight,
	Bot,
	Copy,
	FileText,
	Pencil,
	Play,
	Plus,
	Search,
	Settings2,
	Sun,
	Trash2
} from 'lucide-react';
import React from 'react';
import {
	Alert,
	AlertAction,
	AlertDescription,
	AlertTitle,
	Avatar,
	Badge,
	Button,
	Card,
	Checkbox,
	ContextMenu,
	ContextMenuContent,
	ContextMenuTrigger,
	Dialog,
	DialogBody,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	EmptyState,
	IconButton,
	Input,
	InputGroup,
	Kbd,
	Menu,
	MenuCheckboxItem,
	MenuContent,
	MenuGroup,
	MenuItem,
	MenuLabel,
	MenuRadioGroup,
	MenuRadioItem,
	MenuSeparator,
	MenuShortcut,
	MenuSubContent,
	MenuSubmenu,
	MenuSubTrigger,
	MenuTrigger,
	PageFrame,
	Popover,
	PopoverContent,
	PopoverItem,
	PopoverLabel,
	PopoverSeparator,
	PopoverTrigger,
	SegmentedControl,
	Select,
	SidebarRow,
	SidebarSection,
	Spinner,
	Switch,
	Textarea,
	toasts,
	Tooltip,
	useTheme,
	type TTheme
} from '@/components';

/**
 * Every shared component in its states, for comparing with Capy's /design page side by side. Development builds
 * only; the theme switch at the top shows it light and dark.
 */
export const DesignGallery: React.FC = () => {
	const { theme, setTheme } = useTheme();
	return (
		<PageFrame width="wide">
			<header className="mb-10 flex items-center gap-3">
				<h1 className="text-foreground flex-1 text-2xl font-semibold">Design system</h1>
				<SegmentedControl<TTheme>
					value={theme}
					onValueChange={setTheme}
					options={[
						{ value: 'light', label: 'Light' },
						{ value: 'dark', label: 'Dark' },
						{ value: 'system', label: 'System' }
					]}
				/>
			</header>
			<div className="flex flex-col gap-12">
				<Buttons />
				<Inputs />
				<Toggles />
				<Badges />
				<Menus />
				<Overlays />
				<Feedback />
				<Surfaces />
			</div>
		</PageFrame>
	);
};

const Section: React.FC<{ title: string; children: React.ReactNode }> = (props) => {
	const { title, children } = props;
	return (
		<section className="flex flex-col gap-3">
			<h2 className="text-foreground text-lg font-medium">{title}</h2>
			<Card variant="rows">{children}</Card>
		</section>
	);
};

/** A labelled row of examples, like Capy's gallery rows */
const Row: React.FC<{ label: string; children: React.ReactNode }> = (props) => {
	const { label, children } = props;
	return (
		<div className="flex items-center gap-6 p-4">
			<span className="text-muted-foreground-1 w-36 shrink-0 text-sm">{label}</span>
			<div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">{children}</div>
		</div>
	);
};

const VARIANTS = ['solid', 'soft', 'ghost', 'outline', 'link', 'bare', 'inverse'] as const;
const INTENTS = ['neutral', 'accent', 'danger'] as const;

const Buttons: React.FC = () => (
	<Section title="Buttons">
		{INTENTS.map((intent) => (
			<Row key={intent} label={`Intent ${intent}`}>
				{VARIANTS.map((variant) => (
					<Button key={variant} variant={variant} intent={intent}>
						{variant}
					</Button>
				))}
			</Row>
		))}
		<Row label="Sizes">
			<Button size="xs">
				<Plus />
				Extra small
			</Button>
			<Button size="sm">
				<Plus />
				Small
			</Button>
			<Button size="base">
				<Plus />
				Base
			</Button>
			<Button size="lg">Large</Button>
		</Row>
		<Row label="States">
			<Button variant="ghost" data-selected="">
				Selected
			</Button>
			<Button disabled>Disabled</Button>
			<Button variant="solid" intent="accent">
				Save version
				<Kbd variant="onFill">⌘S</Kbd>
			</Button>
			<Button variant="solid" intent="accent" disabled>
				<Spinner className="text-current" />
				Connecting…
			</Button>
		</Row>
		<Row label="Icon buttons">
			<IconButton label="Extra small, in a row" size="2xs">
				<Plus />
			</IconButton>
			<IconButton label="Small" size="xs">
				<Settings2 />
			</IconButton>
			<IconButton label="Search" shortcut="⌘K">
				<Search />
			</IconButton>
			<IconButton label="Base" size="base">
				<Sun />
			</IconButton>
			<IconButton label="Solid" variant="solid">
				<Copy />
			</IconButton>
			<IconButton label="Delete" intent="danger">
				<Trash2 />
			</IconButton>
		</Row>
		<Row label="Segments">
			<Button shape="segment-start">New page</Button>
			<Button shape="segment-end" className="px-1.5" aria-label="Choose a template">
				<Plus />
			</Button>
		</Row>
	</Section>
);

const Inputs: React.FC = () => {
	const [select, setSelect] = React.useState<string>('sonnet');
	return (
		<Section title="Inputs">
			<Row label="Default">
				<Input placeholder="Base, 32px" className="w-48" />
				<Input size="sm" placeholder="Small, 28px" className="w-48" />
				<Input size="xs" placeholder="Extra small" className="w-40" />
			</Row>
			<Row label="States">
				<Input defaultValue="Invalid" aria-invalid className="w-40" />
				<Input disabled defaultValue="Disabled" className="w-40" />
				<Input font="mono" defaultValue="git@github.com:you/notes.git" className="w-64" />
			</Row>
			<Row label="Ghost, blank, cell">
				<Input variant="ghost" defaultValue="Rename in place" />
				<Input variant="blank" placeholder="Blank" className="w-32" />
				<Input variant="cell" size="sm" defaultValue="Table cell" className="w-32" />
			</Row>
			<Row label="With an icon">
				<InputGroup icon={<Search />} placeholder="Search pages" className="w-64" />
			</Row>
			<Row label="Textarea">
				<Textarea placeholder="Describe this version" className="w-80" />
			</Row>
			<Row label="Select">
				<Select
					value={select}
					onValueChange={setSelect}
					options={[
						{ value: 'sonnet', label: 'Sonnet' },
						{ value: 'opus', label: 'Opus' },
						{ value: 'haiku', label: 'Haiku' }
					]}
					className="w-40"
				/>
				<Select
					variant="ghost"
					value={null}
					placeholder="Placeholder"
					onValueChange={setSelect}
					options={[{ value: 'one', label: 'One' }]}
					className="w-40"
				/>
			</Row>
		</Section>
	);
};

const Toggles: React.FC = () => {
	const [view, setView] = React.useState<'table' | 'list' | 'gallery'>('table');
	return (
		<Section title="Toggles">
			<Row label="Checkbox">
				<Checkbox />
				<Checkbox defaultChecked />
				<Checkbox indeterminate />
				<Checkbox disabled />
				<Checkbox disabled defaultChecked />
			</Row>
			<Row label="Switch">
				<Switch />
				<Switch defaultChecked />
				<Switch disabled />
				<Switch disabled defaultChecked />
			</Row>
			<Row label="Segmented">
				<SegmentedControl
					value={view}
					onValueChange={setView}
					options={[
						{ value: 'table', label: 'Table' },
						{ value: 'list', label: 'List' },
						{ value: 'gallery', label: 'Gallery' }
					]}
				/>
			</Row>
		</Section>
	);
};

const COLORS = [
	'neutral',
	'accent',
	'danger',
	'warning',
	'success',
	'info',
	'purple',
	'pink',
	'orange',
	'lime'
] as const;

const Badges: React.FC = () => (
	<Section title="Badges and keys">
		{(['default', 'ghost', 'filled', 'tint'] as const).map((variant) => (
			<Row key={variant} label={`Badge ${variant}`}>
				{COLORS.map((color) => (
					<Badge key={color} variant={variant} color={color} size="sm">
						{color}
					</Badge>
				))}
			</Row>
		))}
		<Row label="Sizes">
			<Badge size="base">Owner</Badge>
			<Badge size="sm" color="accent">
				Member
			</Badge>
			<Badge size="xs">Extra small</Badge>
			<Badge variant="filled" color="accent" size="count" className="min-w-4 px-1">
				3
			</Badge>
		</Row>
		<Row label="Kbd">
			<Kbd>⇧⌘O</Kbd>
			<Kbd variant="chip">⌘K</Kbd>
			<span className="bg-primary text-primary-foreground inline-flex h-7 items-center rounded px-2">
				<Kbd variant="onFill">⌘S</Kbd>
			</span>
		</Row>
		<Row label="Avatar">
			<Avatar name="Kioku" size="2xs" />
			<Avatar name="Kioku" size="xs" />
			<Avatar name="Claude Code" size="sm" />
			<Avatar name="Benno" size="base" />
			<Avatar name="Life OS" size="lg" />
		</Row>
	</Section>
);

const Menus: React.FC = () => {
	const [isPinned, setIsPinned] = React.useState(false);
	const [showArchived, setShowArchived] = React.useState(true);
	const [layout, setLayout] = React.useState('table');
	return (
		<Section title="Menus">
			<Row label="Dropdown">
				<Menu open={isPinned ? true : undefined} modal={false}>
					<MenuTrigger render={<Button />}>Thread actions</MenuTrigger>
					<MenuContent className="w-56">
						<MenuGroup>
							<MenuLabel>Thread</MenuLabel>
							<MenuItem>
								<Play />
								Run
								<MenuShortcut>⌘R</MenuShortcut>
							</MenuItem>
							<MenuItem>
								<Pencil />
								Rename
								<MenuShortcut>⌘E</MenuShortcut>
							</MenuItem>
							<MenuItem disabled>
								<Settings2 />
								Configure
							</MenuItem>
						</MenuGroup>
						<MenuSeparator />
						<MenuCheckboxItem checked={showArchived} onCheckedChange={setShowArchived}>
							Show archived
						</MenuCheckboxItem>
						<MenuCheckboxItem>Pin thread</MenuCheckboxItem>
						<MenuSeparator />
						<MenuSubmenu>
							<MenuSubTrigger value="Recently updated">Sort</MenuSubTrigger>
							<MenuSubContent>
								<MenuItem>Recently updated</MenuItem>
								<MenuItem>Title</MenuItem>
							</MenuSubContent>
						</MenuSubmenu>
						<MenuSeparator />
						<MenuItem intent="danger">
							<Trash2 />
							Delete
							<MenuShortcut>⌘⌫</MenuShortcut>
						</MenuItem>
					</MenuContent>
				</Menu>
				<label className="text-muted-foreground-1 ml-4 flex items-center gap-2 text-sm">
					<Switch checked={isPinned} onCheckedChange={setIsPinned} />
					Pin open
				</label>
			</Row>
			<Row label="Radio rows">
				<Menu>
					<MenuTrigger render={<Button variant="ghost" />}>Layout</MenuTrigger>
					<MenuContent>
						<MenuRadioGroup value={layout} onValueChange={setLayout}>
							<MenuRadioItem value="table">
								<FileText />
								Table
							</MenuRadioItem>
							<MenuRadioItem value="list">
								<FileText />
								List
							</MenuRadioItem>
						</MenuRadioGroup>
					</MenuContent>
				</Menu>
			</Row>
			<Row label="Context menu">
				<ContextMenu>
					<ContextMenuTrigger className="border-border-2 text-muted-foreground-2 flex h-16 w-56 items-center justify-center rounded-(--radius-card) border-[0.5px] border-dashed text-sm">
						Right-click here
					</ContextMenuTrigger>
					<ContextMenuContent className="w-48">
						<MenuItem>
							<Plus />
							New page inside
						</MenuItem>
						<MenuItem>
							<Pencil />
							Rename
						</MenuItem>
						<MenuSeparator />
						<MenuItem intent="danger">
							<Trash2 />
							Delete
						</MenuItem>
					</ContextMenuContent>
				</ContextMenu>
			</Row>
			<Row label="Action popover">
				<Popover>
					<PopoverTrigger render={<Button variant="ghost" />}>Status</PopoverTrigger>
					<PopoverContent className="w-56 p-1">
						<PopoverLabel>Property</PopoverLabel>
						<PopoverItem>
							<Pencil />
							Edit options
						</PopoverItem>
						<PopoverSeparator />
						<PopoverItem intent="danger">
							<Trash2 />
							Delete property
						</PopoverItem>
					</PopoverContent>
				</Popover>
			</Row>
		</Section>
	);
};

const Overlays: React.FC = () => {
	const [isDialogOpen, setIsDialogOpen] = React.useState(false);
	return (
		<Section title="Overlays">
			<Row label="Tooltip">
				<Tooltip content="New page">
					<Button variant="ghost">Hover me</Button>
				</Tooltip>
				<Tooltip content="Search" shortcut="⌘K">
					<Button variant="ghost">With a shortcut</Button>
				</Tooltip>
			</Row>
			<Row label="Popover">
				<Popover>
					<PopoverTrigger render={<Button />}>Open popover</PopoverTrigger>
					<PopoverContent className="w-64">
						<div className="flex flex-col gap-2">
							<Input size="sm" placeholder="Property name" />
							<Button variant="solid" intent="accent" className="self-end">
								Add
							</Button>
						</div>
					</PopoverContent>
				</Popover>
				<Popover>
					<PopoverTrigger render={<Button variant="ghost" />}>With an arrow</PopoverTrigger>
					<PopoverContent hasArrow className="w-56 text-sm">
						A popover with an arrow pointing at its trigger.
					</PopoverContent>
				</Popover>
			</Row>
			<Row label="Dialog">
				<Button onClick={() => setIsDialogOpen(true)}>Open dialog</Button>
				<Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
					<DialogContent>
						<DialogHeader>
							<DialogTitle>Back up to a git repository</DialogTitle>
							<DialogDescription>Versions sync to it after each save.</DialogDescription>
						</DialogHeader>
						<DialogBody>
							<Input font="mono" placeholder="git@github.com:you/notes.git" />
						</DialogBody>
						<DialogFooter>
							<Button variant="ghost" size="base" onClick={() => setIsDialogOpen(false)}>
								Cancel
							</Button>
							<Button variant="solid" intent="accent" size="base">
								Connect
							</Button>
						</DialogFooter>
					</DialogContent>
				</Dialog>
			</Row>
		</Section>
	);
};

const Feedback: React.FC = () => (
	<Section title="Feedback">
		<Row label="Toast">
			<Button onClick={() => toasts.add({ title: 'Saved a version' })}>Default</Button>
			<Button
				onClick={() =>
					toasts.add({
						title: 'Imported from Notion',
						description: '412 pages, 12 databases, 3,904 rows',
						type: 'success'
					})
				}
			>
				Success
			</Button>
			<Button
				onClick={() =>
					toasts.add({
						title: "Couldn't keep a change",
						description: 'The page changed outside Kioku.',
						type: 'error'
					})
				}
			>
				Error
			</Button>
			<Button
				onClick={() =>
					toasts.add({
						title: 'Shown against the page as it is now',
						description: 'Review it again.',
						type: 'warning'
					})
				}
			>
				Warning
			</Button>
			<Button
				onClick={() =>
					toasts.add({
						title: 'Deleted “Notes”',
						actionProps: { children: 'Undo' }
					})
				}
			>
				With an action
			</Button>
		</Row>
		<Row label="Alert">
			<Alert color="attention">
				<Bot />
				<AlertTitle>Claude Code suggests an edit</AlertTitle>
				<AlertDescription>Adds this week&apos;s goals to the page.</AlertDescription>
				<AlertAction>
					<Button variant="ghost" size="xs">
						Undo
					</Button>
					<Button size="xs">Keep</Button>
				</AlertAction>
			</Alert>
		</Row>
		<Row label="Empty states">
			<EmptyState variant="list" title="No pages yet" />
			<EmptyState variant="boxed" title="No pages match" className="w-64">
				Change the filters to see more.
			</EmptyState>
		</Row>
		<Row label="Spinner">
			<Spinner />
		</Row>
	</Section>
);

const Surfaces: React.FC = () => (
	<Section title="Surfaces">
		<Row label="Cards">
			<Card className="h-20 w-40 p-3 text-sm">Card</Card>
			<Card variant="panel" className="h-20 w-40 p-3 text-sm">
				Panel
			</Card>
			<div className="bg-popover border-border-2 shadow-overlay h-20 w-40 rounded-(--radius-overlay) border-[0.5px] p-3 text-sm">
				Popover
			</div>
		</Row>
		<Row label="Sidebar">
			<div className="bg-background w-60 rounded-(--radius-card) p-2">
				<SidebarRow>
					<Search />
					<span className="flex-1 truncate">Search</span>
					<Kbd variant="chip">⌘K</Kbd>
				</SidebarRow>
				<SidebarRow isActive>
					<FileText />
					<span className="flex-1 truncate">Active page</span>
				</SidebarRow>
				<SidebarSection
					label="Pages"
					className="mt-3"
					action={
						<IconButton label="New page" size="2xs">
							<Plus />
						</IconButton>
					}
				/>
				<SidebarRow>
					<FileText />
					<span className="flex-1 truncate">A page</span>
					<ArrowUpRight className="text-muted-foreground-3" />
				</SidebarRow>
			</div>
		</Row>
	</Section>
);
