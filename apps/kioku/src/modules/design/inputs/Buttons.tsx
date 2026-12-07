import React from 'react';
import {
	Button,
	BUTTON_INTENTS,
	BUTTON_VARIANTS,
	ChevronDownIcon,
	CopyIcon,
	EllipsisIcon,
	ICON_BUTTON_SIZES,
	IconButton,
	Kbd,
	PlusIcon,
	SearchIcon,
	SegmentedControl,
	Settings2Icon,
	Spinner,
	Trash2Icon,
	XIcon,
	type TButtonIntent,
	type TButtonVariant,
	type TIconButtonSize
} from '@/components';
import { Row, Section, SurfaceStrip } from '../kit/Section';

/** `Button` and `IconButton`: every variant with the intents it ships in, sizes, states and the surfaces they sit on */
export const Buttons: React.FC = () => (
	<>
		<Section
			title="Button"
			doc="A variant for the look and an intent for the color role; one primary action per surface"
		>
			{BUTTON_VARIANTS.map((variant) => (
				<Row key={variant} label={variant} rule={VARIANTS[variant].rule}>
					{variant === 'segmented' ? (
						<SegmentedExample />
					) : (
						VARIANTS[variant].intents.map((intent) => (
							<Button key={intent} variant={variant} intent={intent}>
								{VARIANTS[variant].label(intent)}
							</Button>
						))
					)}
				</Row>
			))}
			<Row
				label="Sizes"
				rule="xs 24 in headers and bars, sm 28 the default, base 32 in dialogs, lg 44 for the one action of a start screen"
			>
				{(['xs', 'sm', 'base', 'lg'] as const).map((size) => (
					<Button key={size} variant="outline" size={size}>
						<PlusIcon />
						{size}
					</Button>
				))}
			</Row>
			<Row
				label="Content sized"
				rule="auto, auto-sm and auto-xs have no height or padding, for a button that is only its text or icon in a line"
			>
				<Button variant="bare" size="auto-sm">
					<PlusIcon />
					Add a property
				</Button>
				<Button variant="bare" size="auto-xs">
					Show 3 more
				</Button>
			</Row>
			<Row
				label="States"
				rule="Selected for the current one of a group or an open panel; popup-open while its menu shows; disabled at 55%"
			>
				<Button variant="ghost" data-selected="">
					Selected
				</Button>
				<Button variant="ghost" data-popup-open="">
					Sort
					<ChevronDownIcon />
				</Button>
				<Button disabled>Disabled</Button>
				<Button intent="primary" disabled>
					Disabled primary
				</Button>
			</Row>
			<Row label="With keys" rule="A shortcut rides on the button as Kbd onFill, on a primary only">
				<Button intent="primary">
					Save version
					<Kbd variant="onFill">⌘S</Kbd>
				</Button>
			</Row>
			<Row
				label="Working"
				rule="A spinner replaces the first icon and the button is disabled until the work ends"
			>
				<Button intent="primary" disabled>
					<Spinner className="text-current" />
					Connecting…
				</Button>
				<Button size="xs" disabled>
					<Spinner className="text-current" />
					Syncing
				</Button>
			</Row>
			<Row
				label="Segments"
				rule="A split button: the action, then a narrow segment that opens its choices"
			>
				<span className="flex">
					<Button shape="segment-start">New</Button>
					<Button shape="segment-end" size="icon-sm-narrow" aria-label="Choose a template">
						<ChevronDownIcon />
					</Button>
				</span>
			</Row>
			<Row
				label="Hover and focus"
				rule="Hover or Tab here: hover tints with base-content, keys show the 2px ring outside"
				isWide
			>
				<SurfaceStrip>
					<Button variant="ghost">Ghost</Button>
					<Button variant="soft">Soft</Button>
					<Button variant="outline">Outline</Button>
					<Button>Solid</Button>
					<Button variant="ghost" data-selected="">
						Selected
					</Button>
					<Button intent="primary">Primary</Button>
				</SurfaceStrip>
			</Row>
		</Section>
		<Section
			title="IconButton"
			doc="A button with only an icon; its label shows as the tooltip, with its shortcut, and names it for screen readers"
		>
			<Row
				label="Sizes"
				rule={`${ICON_BUTTON_SIZES.join(', ')}: 20px inside rows, then 24, 28 and 32px with a 14 or 16px icon, and bar, 28px with a 16px icon, in every top bar of the window`}
			>
				{ICON_BUTTON_SIZES.map((size) => (
					<IconButton key={size} label={`Size ${size}`} size={size satisfies TIconButtonSize}>
						<Settings2Icon />
					</IconButton>
				))}
			</Row>
			<Row
				label="Tooltip"
				rule="Hover: the label and the shortcut, after half a second, at once on the next button"
			>
				<IconButton label="Search" shortcut="⌘K">
					<SearchIcon />
				</IconButton>
				<IconButton label="More actions">
					<EllipsisIcon />
				</IconButton>
			</Row>
			<Row
				label="Variants and intents"
				rule="Ghost in the chrome; solid on a card; error for what deletes"
			>
				<IconButton label="Copy" variant="solid">
					<CopyIcon />
				</IconButton>
				<IconButton label="Delete" intent="error">
					<Trash2Icon />
				</IconButton>
				<IconButton label="Close" size="xs">
					<XIcon />
				</IconButton>
			</Row>
		</Section>
	</>
);

const SegmentedExample: React.FC = () => {
	const [value, setValue] = React.useState<'page' | 'markdown'>('page');
	return (
		<SegmentedControl
			value={value}
			onValueChange={setValue}
			options={[
				{ value: 'page', label: 'Page' },
				{ value: 'markdown', label: 'Markdown' }
			]}
		/>
	);
};

/**
 * The rule of each variant and the intents modules ship it in. A new variant fails typecheck here until it has a row.
 */
const VARIANTS: Record<
	TButtonVariant,
	{ rule: string; intents: readonly TButtonIntent[]; label: (intent: TButtonIntent) => string }
> = {
	solid: {
		rule: "The raised plate and the default; primary for the one action that finishes, error for one that can't be undone",
		intents: BUTTON_INTENTS,
		label: (intent) =>
			({ neutral: 'Copy', primary: 'Save version', error: 'Delete forever' })[intent]
	},
	soft: {
		rule: 'A quiet fill for an action that leaves a mode, such as Done',
		intents: ['neutral'],
		label: () => 'Done'
	},
	ghost: {
		rule: 'Toolbar and row actions, quiet until hovered; error for a destructive one in a bar',
		intents: ['neutral', 'error'],
		label: (intent) => (intent === 'error' ? 'Move to Trash' : 'Set property')
	},
	outline: {
		rule: "A setting's action on a card, beside text it acts on",
		intents: ['neutral', 'error'],
		label: (intent) => (intent === 'error' ? 'Disconnect' : 'Reveal in Finder')
	},
	link: {
		rule: 'An action inside running text, in link blue',
		intents: ['neutral'],
		label: () => 'Choose another file'
	},
	bare: {
		rule: 'Only its content, no fill: a control inside a row, a chip or a toolbar that draws its own hover',
		intents: ['neutral'],
		label: () => 'Add a filter'
	},
	segmented: {
		rule: "A SegmentedControl's option, never a button of its own; the card under the chosen one slides",
		intents: ['neutral'],
		label: () => 'Option'
	}
};
