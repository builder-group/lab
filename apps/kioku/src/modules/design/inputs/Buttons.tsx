import React from 'react';
import {
	ArrowLeftIcon,
	ArrowRightIcon,
	Button,
	BUTTON_INTENTS,
	BUTTON_SHAPES,
	BUTTON_SIZES,
	BUTTON_VARIANTS,
	ChevronDownIcon,
	CopyIcon,
	EllipsisIcon,
	HouseIcon,
	ICON_BUTTON_SHAPES,
	ICON_BUTTON_SIZES,
	IconButton,
	Kbd,
	PanelLeftIcon,
	PlusIcon,
	SearchIcon,
	SettingsIcon,
	Spinner,
	ToolbarCapsule,
	Trash2Icon,
	XIcon,
	type TButtonIntent,
	type TButtonVariant
} from '@/components';
import {
	axis,
	Matrix,
	pinned,
	Row,
	Section,
	States,
	SurfaceStrip,
	type TState
} from '../kit/Section';

/**
 * `Button` and `IconButton`: every variant with the intents it ships in, AppKit's sizes, each state pinned, and the
 * surfaces they sit on; then the round toolbar buttons of macOS 26 as an experiment beside today's square ones
 */
export const Buttons: React.FC = () => (
	<>
		<Section
			title="Button"
			doc="macOS's push button and its relatives: a variant for the look, an intent for the color role, AppKit's control sizes; one primary action per surface"
			props={[
				axis('variant', BUTTON_VARIANTS),
				axis('intent', BUTTON_INTENTS),
				axis('size', BUTTON_SIZES),
				axis('shape', BUTTON_SHAPES),
				'disabled, render'
			].join(' · ')}
		>
			{BUTTON_VARIANTS.map((variant) => (
				<Row key={variant} label={variant} rule={VARIANTS[variant].rule}>
					{VARIANTS[variant].intents.map((intent) => (
						<Button key={intent} variant={variant} intent={intent}>
							{VARIANTS[variant].label(intent)}
						</Button>
					))}
				</Row>
			))}
			<Row
				label="Sizes"
				rule="AppKit's: small 20 inside a row, regular 24 the default in forms, panels, popovers and Settings, large 28 in a header or a toolbar, xl 36 for the one action of an empty window"
			>
				{BUTTON_SIZES.filter((size) => size !== 'auto').map((size) => (
					<Button key={size} size={size}>
						<PlusIcon />
						{size}
					</Button>
				))}
			</Row>
			<Row
				label="States"
				rule="One token each: fill-hover under the pointer, fill-pressed while pressed or its popup shows, fill-selected for the current one; macOS's ring on keyboard focus; disabled keeps its fill and dims its label"
				isWide
			>
				<div className="flex flex-col gap-4">
					{STATE_GROUPS.map((columns) => (
						<Matrix
							key={columns.join()}
							rows={STATE_VARIANTS.map((row) => row.label)}
							columns={columns}
							cell={(label, state) => {
								const row = STATE_VARIANTS.find((entry) => entry.label === label);
								return row == null ? null : (
									<Button variant={row.variant} intent={row.intent} {...pinned(state)}>
										{row.text}
									</Button>
								);
							}}
						/>
					))}
				</div>
			</Row>
			<Row
				label="Content sized"
				rule="auto has no height or padding, for a button that is only its text or icon in a line"
			>
				<Button variant="bare" size="auto" className="text-sm">
					<PlusIcon />
					Add a property
				</Button>
				<Button variant="bare" size="auto" className="text-xs">
					Show 3 more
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
				<Button disabled>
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
					<Button shape="segment-end" className="px-1.5" aria-label="Choose a template">
						<ChevronDownIcon />
					</Button>
				</span>
			</Row>
			<Row
				label="Live"
				rule="Hover, press or Tab here, on each surface a button sits on: the fills hold on every one"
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
			doc="A button with only an icon, borderless as macOS's toolbar items; its label shows as the tooltip, with its shortcut, and names it for screen readers"
			props={[
				'label, shortcut',
				axis('size', ICON_BUTTON_SIZES),
				axis('shape', ICON_BUTTON_SHAPES),
				'variant, intent, disabled'
			].join(' · ')}
		>
			<Row
				label="Sizes"
				rule="small 20 with a 14px icon inside a row, regular 24 with 14 beside a field, large 28 with 18 in every top bar of the window, as macOS's toolbar glyphs; the stroke follows the icon"
			>
				{ICON_BUTTON_SIZES.filter((size) => size !== 'xl').map((size) => (
					<IconButton key={size} label={`Size ${size}`} size={size} data-pin="hover">
						<SettingsIcon />
					</IconButton>
				))}
			</Row>
			<Row
				label="States"
				rule="A ghost's fills, the same as a ghost button's: hover, pressed, the ring on keyboard focus, selected for an open panel's button, disabled"
			>
				<States>
					{(pin) => (
						<IconButton label="Show sidebar" size="large" {...pin}>
							<PanelLeftIcon />
						</IconButton>
					)}
				</States>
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
				<IconButton label="Close" size="small">
					<XIcon />
				</IconButton>
			</Row>
		</Section>
		<Section
			title="Experiment: round toolbar buttons"
			doc="macOS 26 draws a toolbar's items as 36pt circles and capsule groups on a plate, which Kioku's top bars don't use yet; the shapes and sizes without the glass, beside today's square buttons, to decide by"
			props="IconButton shape: round, size: xl · ToolbarCapsule: a group of xl icon buttons"
		>
			<Row
				label="Today"
				rule="Square 28 bar buttons with 18px icons, no bezel, a fill only under the pointer: Kioku's top bars"
			>
				<span className="bg-base-300 flex items-center gap-1 rounded p-2">
					<IconButton label="Hide sidebar" size="large">
						<PanelLeftIcon />
					</IconButton>
					<IconButton label="Back" size="large">
						<ArrowLeftIcon />
					</IconButton>
					<IconButton label="Forward" size="large">
						<ArrowRightIcon />
					</IconButton>
					<IconButton label="Home" size="large">
						<HouseIcon />
					</IconButton>
					<span className="flex-1" />
					<IconButton label="Copy link" size="large">
						<CopyIcon />
					</IconButton>
					<IconButton label="More actions" size="large">
						<EllipsisIcon />
					</IconButton>
				</span>
			</Row>
			<Row
				label="Round"
				rule="Notes' and Finder's toolbar on macOS 26: 36 circles with 18px icons on a plate, a capsule for a group of items that belong together, back and forward in one"
			>
				<span className="bg-base-300 flex items-center gap-2 rounded p-2">
					<IconButton label="Hide sidebar" size="xl" shape="round">
						<PanelLeftIcon />
					</IconButton>
					<ToolbarCapsule aria-label="History">
						<IconButton label="Back" size="xl">
							<ArrowLeftIcon />
						</IconButton>
						<IconButton label="Forward" size="xl">
							<ArrowRightIcon />
						</IconButton>
					</ToolbarCapsule>
					<span className="flex-1" />
					<ToolbarCapsule aria-label="Page">
						<IconButton label="Copy link" size="xl">
							<CopyIcon />
						</IconButton>
						<IconButton label="More actions" size="xl">
							<EllipsisIcon />
						</IconButton>
					</ToolbarCapsule>
				</span>
			</Row>
			<Row label="Round states" rule="The circle keeps its plate; the fills of a ghost sit on it">
				<States states={['rest', 'hover', 'pressed', 'focus', 'disabled']}>
					{(pin) => (
						<IconButton label="Hide sidebar" size="xl" shape="round" {...pin}>
							<PanelLeftIcon />
						</IconButton>
					)}
				</States>
			</Row>
		</Section>
	</>
);

/** The rows of the states matrix: each variant and intent the window ships */
const STATE_VARIANTS: readonly {
	label: string;
	variant: TButtonVariant;
	intent: TButtonIntent;
	text: string;
}[] = [
	{ label: 'solid', variant: 'solid', intent: 'neutral', text: 'Copy' },
	{ label: 'solid primary', variant: 'solid', intent: 'primary', text: 'Save' },
	{ label: 'solid error', variant: 'solid', intent: 'error', text: 'Delete' },
	{ label: 'soft', variant: 'soft', intent: 'neutral', text: 'Done' },
	{ label: 'ghost', variant: 'ghost', intent: 'neutral', text: 'Sort' },
	{ label: 'outline', variant: 'outline', intent: 'neutral', text: 'Reveal' },
	{ label: 'link', variant: 'link', intent: 'neutral', text: 'Choose' },
	{ label: 'bare', variant: 'bare', intent: 'neutral', text: 'Add' }
];

// The states in two matrices, so each fits beside the other theme's
const STATE_GROUPS = [
	['rest', 'hover', 'pressed'],
	['focus', 'selected', 'disabled']
] as const satisfies readonly (readonly TState[])[];

/**
 * The rule of each variant and the intents modules ship it in. A new variant fails typecheck here until it has a row.
 */
const VARIANTS: Record<
	TButtonVariant,
	{ rule: string; intents: readonly TButtonIntent[]; label: (intent: TButtonIntent) => string }
> = {
	solid: {
		rule: "macOS's push button and the default: a plate on a hairline; primary for the one action that finishes, error for one that can't be undone",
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
		rule: "macOS's toolbar item: no bezel, quiet until hovered; error for a destructive one in a bar",
		intents: ['neutral', 'error'],
		label: (intent) => (intent === 'error' ? 'Move to Trash' : 'Set property')
	},
	outline: {
		rule: "A setting's action beside text it acts on, a hairline that holds on any surface",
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
	}
};
