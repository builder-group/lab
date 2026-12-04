import React from 'react';
import {
	ArrowDownUpIcon,
	Button,
	Dialog,
	DialogBody,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	EyeOffIcon,
	Input,
	ListFilterIcon,
	Popover,
	PopoverContent,
	PopoverItem,
	PopoverLabel,
	PopoverSeparator,
	PopoverTrigger,
	tellError,
	toasts,
	toastWithUndo,
	Tooltip,
	Trash2Icon,
	type TToastType
} from '@/components';
import { Row, Section } from '../kit/Section';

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
						<Input size="sm" defaultValue="Field notes" aria-label="Title" />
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
					<PopoverContent className="w-(--w-menu) p-1">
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
		</Section>
		<Section
			title="Dialog"
			doc="A modal window for a decision or a flow of its own; Escape and × close it"
		>
			<Row
				label="Sizes"
				rule="base for a question, wide for a window of its own such as Import; ⌘K is the palette size"
			>
				<DialogExample size="base" />
				<DialogExample size="wide" />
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
		</Section>
		<Section
			title="Toasts"
			doc="News in the window's corner, in the app's theme; three at most, the latest in front"
		>
			<Row
				label="Types"
				rule="success, warning, error and loading, then plain; a title, and a reason under it when there is one"
			>
				{TOAST_TYPES.map((type) => (
					<Button
						key={type}
						variant="outline"
						size="xs"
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
				rule="toastWithUndo: an action that can be taken back says what happened in its own words"
			>
				<Button
					variant="outline"
					size="xs"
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
			<Row label="tellError" rule="A failure says what didn't happen, then why">
				<Button
					variant="outline"
					size="xs"
					intent="error"
					onClick={() => tellError("Couldn't move the page", new Error('The folder is read-only'))}
				>
					Fail
				</Button>
			</Row>
		</Section>
	</>
);

const DialogExample: React.FC<{ size: 'base' | 'wide' }> = (props) => {
	const { size } = props;
	const [isOpen, setIsOpen] = React.useState(false);
	return (
		<Dialog open={isOpen} onOpenChange={setIsOpen}>
			<Button variant="outline" onClick={() => setIsOpen(true)}>
				{size === 'base' ? 'Base' : 'Wide'}
			</Button>
			<DialogContent size={size}>
				<DialogHeader>
					<DialogTitle>Delete “Field notes” forever?</DialogTitle>
					<DialogDescription>It leaves Trash and can't be restored.</DialogDescription>
				</DialogHeader>
				<DialogBody />
				<DialogFooter>
					<Button variant="ghost" onClick={() => setIsOpen(false)}>
						Cancel
					</Button>
					<Button intent="error" onClick={() => setIsOpen(false)}>
						Delete forever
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
