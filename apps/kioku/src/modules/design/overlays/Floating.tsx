import React from 'react';
import {
	Alert,
	AnchoredCard,
	AnchoredTooltip,
	ArrowDownUpIcon,
	Button,
	cn,
	Dialog,
	DialogBody,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	EyeOffIcon,
	HelpTip,
	Input,
	ListFilterIcon,
	ListRow,
	Marquee,
	Popover,
	PopoverContent,
	PopoverControlRow,
	PopoverDrillItem,
	PopoverHeader,
	PopoverItem,
	PopoverLabel,
	PopoverSeparator,
	PopoverSubContent,
	PopoverSubmenu,
	PopoverSubTrigger,
	PopoverTrigger,
	RefreshCwIcon,
	Rows3Icon,
	Switch,
	tellError,
	toasts,
	toastWithUndo,
	Tooltip,
	TooltipSide,
	trackMarquee,
	Trash2Icon,
	useDrillIn,
	useRested,
	type TAlertAction,
	type TMarquee,
	type TToastType
} from '@/components';
import { Row, Section } from '../kit/Section';

const AnchoredTooltipDemo: React.FC = () => {
	const [row, setRow] = React.useState<HTMLElement | null>(null);
	const isRested = useRested(row != null ? 'row' : null);
	return (
		<>
			<ListRow
				className="w-(--w-menu-sm)"
				data-highlighted={row != null ? '' : undefined}
				onPointerMove={(event) => setRow(event.currentTarget)}
				onPointerLeave={() => setRow(null)}
			>
				Synced block
			</ListRow>
			{isRested && row != null ? (
				<AnchoredTooltip anchor={row} side="right" content="The same content in several places." />
			) : null}
		</>
	);
};

const AnchoredCardDemo: React.FC = () => {
	const [anchor, setAnchor] = React.useState<HTMLElement | null>(null);
	const [isOver, setIsOver] = React.useState(false);
	const isRested = useRested(isOver ? 'link' : null);
	return (
		<>
			<Button
				variant="link"
				size="auto"
				onPointerEnter={(event) => {
					setAnchor(event.currentTarget);
					setIsOver(true);
				}}
				onPointerLeave={() => setIsOver(false)}
			>
				Field notes
			</Button>
			{anchor != null ? (
				<AnchoredCard open={isRested} anchor={anchor} className="w-(--w-menu-lg) p-4 text-sm">
					Notes from the walk along the river, kept beside the map.
				</AnchoredCard>
			) : null}
		</>
	);
};

/** Popovers, dialogs, tooltips and toasts, each live from its trigger */
export const Floating: React.FC = () => (
	<>
		<Section
			title="Popover"
			doc="A floating panel from its trigger; rows of actions in one are PopoverItems, as a menu's"
		>
			<Row
				label="Panel"
				rule="8px of padding around content; closes on a click outside or Escape and gives focus back"
			>
				<Popover>
					<PopoverTrigger render={<Button variant="outline" />}>Rename…</PopoverTrigger>
					<PopoverContent className="w-(--w-menu-lg)">
						<Input defaultValue="Field notes" aria-label="Title" />
					</PopoverContent>
				</Popover>
				<Popover>
					<PopoverTrigger render={<Button variant="outline" />}>With arrow</PopoverTrigger>
					<PopoverContent hasArrow side="top" className="text-sm">
						Points at what it is about
					</PopoverContent>
				</Popover>
			</Row>
			<Row
				label="Rows"
				rule="p-1 for rows: a label, PopoverItems that highlight on hover and focus, a rule, a danger row"
			>
				<Popover>
					<PopoverTrigger render={<Button variant="outline" />}>Column</PopoverTrigger>
					<PopoverContent className="w-(--w-menu) p-(--menu-inset)">
						<PopoverLabel>Status</PopoverLabel>
						<PopoverItem>
							<ListFilterIcon />
							Filter
						</PopoverItem>
						<PopoverItem>
							<ArrowDownUpIcon />
							Sort
						</PopoverItem>
						<PopoverItem>
							<EyeOffIcon />
							Hide
						</PopoverItem>
						<PopoverSeparator />
						<PopoverItem intent="error">
							<Trash2Icon />
							Delete property
						</PopoverItem>
					</PopoverContent>
				</Popover>
			</Row>
			<Row
				label="Submenu"
				rule="A floating menu's › opens beside it on a hover or →, the menu staying; it flips where there is no room, ← and Escape close it"
			>
				<Popover>
					<PopoverTrigger render={<Button variant="outline" />}>Column</PopoverTrigger>
					<PopoverContent className="w-(--w-menu) p-(--menu-inset)">
						<PopoverSubmenu>
							<PopoverSubTrigger value="Select">
								<RefreshCwIcon />
								Change type
							</PopoverSubTrigger>
							<PopoverSubContent aria-label="Change type" closeOnClick>
								<PopoverItem>Text</PopoverItem>
								<PopoverItem isChecked>Select</PopoverItem>
								<PopoverItem>Status</PopoverItem>
							</PopoverSubContent>
						</PopoverSubmenu>
						<PopoverItem>
							<EyeOffIcon />
							Hide
						</PopoverItem>
					</PopoverContent>
				</Popover>
			</Row>
			<Row
				label="Drill-in"
				rule="A panel's › replaces its page under ← Title ×: ← goes back, × and Escape close it, and it opens on its first page again"
			>
				<DrillInExample />
			</Row>
		</Section>
		<Section
			title="Dialog"
			doc="A modal window for a flow of its own, with fields; Escape and × close it"
		>
			<Row
				label="Variants"
				rule="default for a flow with fields, such as Import; a question is an Alert; ⌘K and Move to are palette, near the top"
			>
				<DialogExample />
			</Row>
		</Section>
		<Section
			title="Alert"
			doc="A question that waits for an answer, macOS's alert: a narrow card with a bold title, a short line and its buttons"
			props="title, message?, actions: { label, isDestructive?, onAction }[], cancelLabel?, onCancel"
		>
			<Row
				label="Side by side"
				rule="Two short buttons share the width, Cancel first; the first action is the default, focused, which Return presses and Escape cancels"
			>
				<AlertExample
					trigger="Remove sorting"
					title="Would you like to remove sorting?"
					message="The rows then stay in the order you drag them to."
					actions={[{ label: 'Remove' }]}
					cancelLabel="Don't remove"
				/>
			</Row>
			<Row
				label="Stacked"
				rule="A label longer than half the width stacks every button full width, the default on top and Cancel last"
			>
				<AlertExample
					trigger="Delete original"
					title="Delete original?"
					message="These blocks are synced in 2 other pages. If you delete the original, the blocks will no longer be synced."
					actions={[{ label: 'Delete and unsync copies', isDestructive: true }]}
				/>
			</Row>
			<Row
				label="isDestructive"
				rule="An action that deletes or takes away is red, a filled red button where it is the default; any other default is the accent"
			>
				<AlertExample
					trigger="Destructive"
					title="Move 3 pages to Trash?"
					message="Undo brings them back."
					actions={[{ label: 'Move to Trash', isDestructive: true }]}
				/>
				<AlertExample
					trigger="Not destructive"
					title="Save a version?"
					message="Every change not in a version yet goes into it."
					actions={[{ label: 'Save' }]}
				/>
			</Row>
		</Section>
		<Section
			title="Marquee"
			doc="The rectangle a drag from an empty place draws to select what it crosses: blocks in a page, rows and cards in a view"
			props="box: { x0, y0, x1, y1 } | null; trackMarquee(start, { onBox, onEnd(isDrawn) })"
		>
			<Row
				label="Drag"
				rule="Drawn once the pointer has gone a few pixels, so a click stays a click; what it touches shows selected as it goes"
				isWide
			>
				<MarqueeExample />
			</Row>
		</Section>
		<Section title="Tooltip" doc="A short label, and its shortcut, on hover or keyboard focus">
			<Row
				label="Hover or Tab"
				rule="After half a second, then at once on the next one; Escape hides it but goes on to where the keys are"
			>
				<Tooltip content="Search" shortcut="⌘K">
					<Button variant="ghost">With a shortcut</Button>
				</Tooltip>
				<Tooltip content="Only on this Mac">
					<Button variant="ghost">Label alone</Button>
				</Tooltip>
			</Row>
			<Row
				label="TooltipSide"
				rule="Below by default; a region whose tooltips would cover what it acts on asks for another side, as the selection bar's open above it"
			>
				<TooltipSide side="top">
					<Tooltip content="Bold" shortcut="⌘B">
						<Button variant="ghost">Opens above</Button>
					</Tooltip>
				</TooltipSide>
			</Row>
			<Row
				label="HelpTip"
				rule="A ? beside a name whose tooltip says what it does, so its row stays one line; hover or Tab shows it, a press does nothing else"
			>
				<span className="text-base-content flex items-center gap-1.5 text-sm">
					Feeds
					<HelpTip>The feeds' addresses, separated by spaces.</HelpTip>
				</span>
				<PopoverControlRow
					render={<div />}
					control={<Switch defaultChecked aria-label="Show weekends" />}
					className="w-56"
				>
					Show weekends
					<HelpTip>Saturdays and Sundays get a column of their own.</HelpTip>
				</PopoverControlRow>
			</Row>
			<Row
				label="AnchoredTooltip"
				rule="Beside a row that rests highlighted while the focus stays elsewhere, as the / menu's, the pointer passing through it"
			>
				<AnchoredTooltipDemo />
			</Row>
			<Row
				label="AnchoredCard"
				rule="What a link leads to, under it once the pointer rests there, above it without room below, as a page link's preview; its owner shows and holds it"
			>
				<AnchoredCardDemo />
			</Row>
		</Section>
		<Section
			title="Toasts"
			doc="News in the window's corner, in the app's theme, with the time it has left around its ×; three at most, the latest alone in front with the others counted behind it, spread under the pointer"
		>
			<Row
				label="Types"
				rule="success and plain go after 6 seconds, a warning after 20, an error and loading stay; a title, and a reason under it when there is one"
			>
				{TOAST_TYPES.map((type) => (
					<Button
						key={type}
						variant="outline"
						size="regular"
						onClick={() =>
							toasts.add({ type, title: TOAST_TITLES[type], description: 'Field notes' })
						}
					>
						{type}
					</Button>
				))}
			</Row>
			<Row
				label="With Undo"
				rule="toastWithUndo: an action that can be taken back says what happened in its own words, for 20 seconds"
			>
				<Button
					variant="outline"
					size="regular"
					onClick={() =>
						toastWithUndo({
							title: 'Moved to Trash',
							description: 'Field notes',
							undo: () => Promise.resolve(),
							failure: "Couldn't restore the page"
						})
					}
				>
					Move to Trash
				</Button>
			</Row>
			<Row
				label="tellError"
				rule="A failure says what didn't happen, then why, and stays until it is closed"
			>
				<Button
					variant="outline"
					size="regular"
					intent="error"
					onClick={() => tellError("Couldn't move the page", new Error('The folder is read-only'))}
				>
					Fail
				</Button>
			</Row>
		</Section>
	</>
);

const DrillInExample: React.FC = () => {
	const [isOpen, setIsOpen] = React.useState(false);
	const drill = useDrillIn<'settings' | 'layout'>('settings');
	return (
		<Popover
			open={isOpen}
			opener="trigger"
			onOpenChange={(next) => {
				setIsOpen(next);
				drill.reset();
			}}
		>
			<PopoverTrigger render={<Button variant="outline" />}>View settings</PopoverTrigger>
			<PopoverContent aria-label="View settings" className="flex w-(--w-menu) flex-col p-0">
				<PopoverHeader
					title={drill.isRoot ? 'View settings' : 'Layout'}
					onBack={drill.isRoot ? undefined : drill.back}
					onClose={() => setIsOpen(false)}
				/>
				<div className="flex flex-col p-1 pt-0">
					{drill.isRoot ? (
						<PopoverDrillItem value="Table" onClick={() => drill.go('layout')}>
							<Rows3Icon />
							Layout
						</PopoverDrillItem>
					) : (
						<>
							<PopoverItem isChecked>Table</PopoverItem>
							<PopoverItem>Board</PopoverItem>
							<PopoverSeparator />
							<PopoverControlRow control={<Switch defaultChecked />}>
								Show database title
							</PopoverControlRow>
						</>
					)}
				</div>
			</PopoverContent>
		</Popover>
	);
};

/** An alert live from its trigger, closing on any answer */
/** Tiles a rectangle dragged from the empty area around them selects */
const MarqueeExample: React.FC = () => {
	const [box, setBox] = React.useState<TMarquee | null>(null);
	const [picked, setPicked] = React.useState<ReadonlySet<number>>(() => new Set());
	const tilesRef = React.useRef<(HTMLDivElement | null)[]>([]);
	return (
		<div
			className="bg-base-100 border-separator grid w-full grid-cols-4 gap-3 rounded-(--radius-card) border-[0.5px] p-6 select-none"
			onPointerDown={(event) => {
				if (event.button !== 0) {
					return;
				}
				event.preventDefault();
				trackMarquee(
					{ x: event.clientX, y: event.clientY },
					{
						onBox: (drawn) => {
							setBox(drawn);
							const crossed = new Set<number>();
							tilesRef.current.forEach((tile, i) => {
								const rect = tile?.getBoundingClientRect();
								if (
									rect != null &&
									rect.right > Math.min(drawn.x0, drawn.x1) &&
									rect.left < Math.max(drawn.x0, drawn.x1) &&
									rect.bottom > Math.min(drawn.y0, drawn.y1) &&
									rect.top < Math.max(drawn.y0, drawn.y1)
								) {
									crossed.add(i);
								}
							});
							setPicked(crossed);
						},
						onEnd: (isDrawn) => {
							setBox(null);
							if (!isDrawn) {
								setPicked(new Set());
							}
						}
					}
				);
			}}
		>
			{[0, 1, 2, 3].map((i) => (
				<div
					key={i}
					ref={(element) => {
						tilesRef.current[i] = element;
					}}
					className={cn(
						'shadow-card h-12 rounded-(--radius-card) border-[0.5px] border-(--card-edge) transition-colors duration-100',
						picked.has(i) ? 'bg-primary/10' : 'bg-base-100'
					)}
				/>
			))}
			<Marquee box={box} />
		</div>
	);
};

const AlertExample: React.FC<{
	trigger: string;
	title: string;
	message?: string;
	actions: readonly [Omit<TAlertAction, 'onAction'>, ...Omit<TAlertAction, 'onAction'>[]];
	cancelLabel?: string;
}> = (props) => {
	const { trigger, title, message, actions, cancelLabel } = props;
	const [isOpen, setIsOpen] = React.useState(false);
	const [first, ...rest] = actions;
	const close = (): void => setIsOpen(false);
	return (
		<>
			<Button variant="outline" onClick={() => setIsOpen(true)}>
				{trigger}
			</Button>
			<Alert
				open={isOpen}
				title={title}
				message={message}
				actions={[
					{ ...first, onAction: close },
					...rest.map((action) => ({ ...action, onAction: close }))
				]}
				cancelLabel={cancelLabel}
				onCancel={close}
			/>
		</>
	);
};

const DialogExample: React.FC = () => {
	const [isOpen, setIsOpen] = React.useState(false);
	return (
		<Dialog open={isOpen} onOpenChange={setIsOpen}>
			<Button variant="outline" onClick={() => setIsOpen(true)}>
				Base
			</Button>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>Add a favorite</DialogTitle>
					<DialogDescription>
						A page you open often, kept at the top of the sidebar.
					</DialogDescription>
				</DialogHeader>
				<DialogBody>
					<Input aria-label="Page" placeholder="Search pages…" />
				</DialogBody>
				<DialogFooter>
					<Button variant="ghost" onClick={() => setIsOpen(false)}>
						Cancel
					</Button>
					<Button intent="primary" onClick={() => setIsOpen(false)}>
						Add
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
};

// Every type, so a new one fails typecheck until it has a title here
const TOAST_TITLES: Record<TToastType, string> = {
	success: 'Backed up',
	warning: 'Some pages were left out',
	error: "Couldn't sync",
	loading: 'Importing from Notion…'
};

const TOAST_TYPES = Object.keys(TOAST_TITLES) as TToastType[];
