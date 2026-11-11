import { assignNodes, boardStatus } from '@/modules/board-layout';
import { boardUnits } from '@/modules/board-layout/units';
import type { DiagramNode } from '@/modules/diagram';
import type { CommandContext } from './commands';
import {
	DEFAULT_PORT_RADIUS,
	FIT_PORT_RADIUS,
	getViewSettings,
	SHEET_SHAPES,
	sheetSizeForDiagram,
	updateViewSettings,
	type LabelMode,
	type SheetGuide,
	type ViewSettings
} from './viewSettings';

export interface RadioOption {
	value: string;
	label: string;
	hint?: string;
	tip?: string;
}

export type MenuEntry =
	| { type: 'command'; id: string }
	| { type: 'separator' }
	| { type: 'heading'; label: string }
	| { type: 'submenu'; label: string; tip?: string; items: MenuEntry[]; itemsFor?: (context: CommandContext) => MenuEntry[]; visible?: (context: CommandContext) => boolean; badge?: () => string | null }
	| { type: 'toggle'; label: string; tip?: string; get: () => boolean; set: (on: boolean) => void }
	| { type: 'radio'; options: RadioOption[]; get: () => string; set: (value: string) => void }
	| { type: 'action'; label: string; run: (context: CommandContext) => void; enabled?: (context: CommandContext) => boolean };

const command = (id: string): MenuEntry => ({ type: 'command', id });
const separator: MenuEntry = { type: 'separator' };
const heading = (label: string): MenuEntry => ({ type: 'heading', label });

type BooleanOption = { [K in keyof ViewSettings]: ViewSettings[K] extends boolean ? K : never }[keyof ViewSettings];

function viewToggle(key: BooleanOption, label: string, tip?: string): MenuEntry {
	return {
		type: 'toggle',
		label,
		...(tip ? { tip } : {}),
		get: () => getViewSettings()[key],
		set: (on) => updateViewSettings({ [key]: on })
	};
}

function viewRadio(key: keyof ViewSettings, options: RadioOption[], fallback?: string): MenuEntry {
	const stringly = (value: unknown): string => (value === null || value === undefined ? (fallback ?? '') : String(value));
	return {
		type: 'radio',
		options,
		get: () => stringly(getViewSettings()[key]),
		set: (value) => {
			const current = getViewSettings()[key];
			const typed = typeof current === 'number' ? Number(value) : value === fallback ? null : value;
			updateViewSettings({ [key]: typed } as Partial<ViewSettings>);
		}
	};
}

const LABEL_MODES: { value: LabelMode; label: string; tip: string }[] = [
	{ value: 'always', label: 'Always', tip: 'On every component, and in exports.' },
	{ value: 'hover', label: 'On hover', tip: 'On the component under the cursor, or a selected one.' },
	{ value: 'selected', label: 'When selected', tip: 'Only on a selected component.' },
	{ value: 'never', label: 'Never', tip: 'Not on the canvas, and not in exports.' }
];

function setSheet(patch: Partial<SheetGuide>): void {
	updateViewSettings({ sheetGuide: { ...getViewSettings().sheetGuide, ...patch } });
}

const SHEET_MENU: MenuEntry[] = [
	command('view.sheet'),
	separator,
	heading('Paper format'),
	{
		type: 'radio',
		options: SHEET_SHAPES.slice(0, 4).map((shape) => ({ value: shape.id, label: shape.label, hint: shape.hint })),
		get: () => getViewSettings().sheetGuide.shapeId,
		set: (shapeId) => setSheet({ shapeId })
	},
	separator,
	heading('Not for print'),
	{
		type: 'radio',
		options: SHEET_SHAPES.slice(4).map((shape) => ({ value: shape.id, label: shape.label, hint: shape.hint })),
		get: () => getViewSettings().sheetGuide.shapeId,
		set: (shapeId) => setSheet({ shapeId })
	},
	separator,
	heading('Orientation'),
	{
		type: 'radio',
		options: [
			{ value: 'landscape', label: 'Landscape' },
			{ value: 'portrait', label: 'Portrait' }
		],
		get: () => getViewSettings().sheetGuide.orientation,
		set: (orientation) => setSheet({ orientation: orientation as SheetGuide['orientation'] })
	},
	separator,
	{
		type: 'action',
		label: 'Fit sheet to diagram',
		enabled: () => getViewSettings().sheetGuide.visible,
		run: (context) => {
			const sizeWorld = sheetSizeForDiagram(getViewSettings().sheetGuide, context.editor.getDoc());
			if (sizeWorld === null) {
				context.ui.notify('Nothing to fit yet. Add a component first.');
				return;
			}
			setSheet({ sizeWorld });
			context.ui.notify('Sheet fitted to your diagram');
		}
	}
];

const VIEW_MENU: MenuEntry[] = [
	command('view.schematic'),
	command('view.board-layout'),
	separator,
	heading('Canvas'),
	{
		type: 'submenu',
		label: 'Sheet guides',
		tip: 'A paper outline to lay the diagram out against. It never prints.',
		badge: () => {
			const { sheetGuide } = getViewSettings();
			return sheetGuide.visible ? (SHEET_SHAPES.find((shape) => shape.id === sheetGuide.shapeId)?.label ?? null) : null;
		},
		items: SHEET_MENU
	},
	{
		type: 'submenu',
		label: 'Navigation',
		tip: 'How scrolling moves the canvas: a mouse wheel zooms, two fingers on a trackpad pan.',
		items: [
			viewRadio(
				'wheelDevice',
				[
					{ value: 'auto', label: 'Auto', hint: 'guesses the device' },
					{ value: 'mouse', label: 'Mouse', hint: 'scroll zooms, drag pans' },
					{ value: 'trackpad', label: 'Trackpad', hint: 'two fingers pan, pinch zooms' }
				],
				'auto'
			)
		]
	},
	viewToggle('snapToComponents', 'Snapping', 'Line a dragged component up with the ones around it.'),
	viewToggle('showValidationPins', 'Validation pins', 'Markers over each issue on the canvas. The issue count and checks still list everything.'),
	viewToggle('hoverShowsTooltips', 'Hints', "On hover: a port's name, and hints such as dragging a wire to move its segment."),
	{
		type: 'submenu',
		label: 'Components',
		tip: "When each component's name and specs show, and what hovering one offers.",
		items: [
			heading('Name label'),
			viewRadio('componentNameMode', LABEL_MODES),
			separator,
			heading('Specs label'),
			viewRadio('componentSpecsMode', LABEL_MODES),
			separator,
			heading('On hover'),
			viewToggle('showComponentTooltips', 'Description', 'A card beside the hovered component saying what it is.'),
			viewToggle('hoverShowsActions', 'Actions', 'Action pills such as sizing calculators. Selecting a component still offers them.')
		]
	},
	{
		type: 'submenu',
		label: 'Ports',
		tip: 'How port labels read, which ports show one, and how big the dots are.',
		items: [
			heading('Labels'),
			viewRadio('portLabelStyle', [
				{ value: 'markings', label: 'Manufacturer markings', tip: 'What the device itself prints beside the terminal.' },
				{ value: 'standard', label: 'Wireframed standardised', tip: 'The same label for the same kind of terminal, so a drawing reads alike across brands.' }
			]),
			viewToggle('showWiredPortLabels', 'Show on wired ports', "Keep a port's label once a wire lands on it. Off, only unwired ports are labelled."),
			separator,
			heading('Dot size'),
			viewRadio('portRadius', [
				{ value: '5', label: 'Small', hint: '10px' },
				{ value: String(DEFAULT_PORT_RADIUS), label: 'Default', hint: '14px' },
				{ value: '12', label: 'Large', hint: '24px' },
				{ value: '18', label: 'Extra Large', hint: '36px' },
				{ value: String(FIT_PORT_RADIUS), label: 'Max', hint: 'fits' }
			])
		]
	},
	{
		type: 'submenu',
		label: 'Wires',
		tip: 'Wire labels, their size and which length they print, and cable numbers.',
		items: [
			viewToggle('showWireLabels', 'Labels', "Each wire's cable size and length, on the canvas and in exports."),
			viewToggle('showWireNumbers', 'Numbers', "Each cable's number at both ends of its wire, matching the cable schedule."),
			separator,
			heading('Label size'),
			viewRadio('wireLabelFontSize', [
				{ value: '8', label: 'Small', hint: '8px' },
				{ value: '10', label: 'Default', hint: '10px' },
				{ value: '14', label: 'Large', hint: '14px' },
				{ value: '20', label: 'Extra Large', hint: '20px' },
				{ value: '32', label: 'Huge', hint: '32px' }
			]),
			separator,
			heading('Length shown'),
			viewRadio('wireLengthLabel', [
				{ value: 'both', label: 'Both', hint: 'cable, then run', tip: "This cable's length, with the whole run it belongs to underneath." },
				{ value: 'run', label: 'Run length only', hint: 'source to load', tip: 'The length of the whole circuit run, from source to load, which the cable is sized on.' },
				{ value: 'segment', label: 'Segment length only', hint: 'this cable', tip: 'Just this piece of cable, which is what you cut and buy.' }
			])
		]
	},
	separator,
	command('panels.left'),
	command('panels.right')
];

function openCalculator(slug: string): (context: CommandContext) => void {
	return (context) => context.ui.openDialog({ kind: 'calculator', slug });
}

/** Add a menu entry by listing a command id, or a view option from `viewToggle`, in the place it belongs. */
export const MENU_BAR: { label: string; items: MenuEntry[] }[] = [
	{
		label: 'File',
		items: [
			command('file.new'),
			command('file.templates'),
			command('file.open'),
			command('file.save'),
			command('file.save-as'),
			separator,
			command('file.versions'),
			separator,
			command('file.export'),
			command('file.export-supplies'),
			command('file.export-json'),
			separator,
			command('file.clear')
		]
	},
	{ label: 'View', items: VIEW_MENU },
	{
		label: 'Tools',
		items: [
			heading('Build'),
			command('build.system'),
			command('build.questions'),
			command('build.bank'),
			command('build.array'),
			command('build.board'),
			separator,
			heading('Arrange'),
			command('layout.auto'),
			command('layout.template'),
			command('layout.tidy'),
			command('layout.route'),
			separator,
			heading('Recalculate'),
			command('tools.run-lengths'),
			command('sizing.wires'),
			command('sizing.fuses'),
			separator,
			command('help.tour')
		]
	},
	{ label: 'Documents', items: [command('docs.schedules'), command('docs.materials'), command('docs.costs')] },
	{
		label: 'Calculators',
		items: [
			{ type: 'action', label: 'Wire size', run: openCalculator('wire-size') },
			{ type: 'action', label: 'Fuse size', run: openCalculator('fuse-size') },
			{ type: 'action', label: 'Inverter size', run: openCalculator('inverter-sizer') },
			{ type: 'action', label: 'Battery bank', run: openCalculator('battery-bank-builder') },
			{ type: 'action', label: 'Solar & MPPT', run: openCalculator('solar-array-sizer') },
			{ type: 'action', label: 'Energy budget', run: openCalculator('energy-budget') },
			{ type: 'action', label: 'DC-DC charger', run: openCalculator('dc-dc-charger-sizer') },
			{ type: 'action', label: 'Shore power charging', run: openCalculator('shore-power-calculator') },
			{ type: 'action', label: 'AWG to mm²', run: openCalculator('awg-mm2-converter') },
			{ type: 'action', label: 'Battery state of charge', run: openCalculator('battery-soc') }
		]
	}
];

/** One part's board options, from the boards this diagram has now. */
function boardEntries(context: CommandContext): MenuEntry[] {
	const [nodeId] = context.nodeIds;
	const node = context.editor.doc.nodes.find((candidate) => candidate.id === nodeId);
	if (!node) return [];
	const status = boardStatus(context.editor.doc, node, boardUnits());
	if (!status) return [];
	const assign = (target: string | null) => (menuContext: CommandContext) => {
		const result = assignNodes(menuContext.editor.getDoc(), menuContext.nodeIds, target, boardUnits());
		menuContext.editor.apply(() => result.doc);
		menuContext.ui.notify(result.message);
	};
	return [
		...status.sheet.boards.map((board): MenuEntry => ({ type: 'action', label: board.name, enabled: () => board.id !== status.boardId, run: assign(board.id) })),
		{ type: 'action', label: 'New board', run: assign('new') },
		separator,
		{ type: 'action', label: 'Not on a board', enabled: () => status.status !== 'skipped', run: assign(null) },
		command('board.show')
	];
}

export const NODE_MENU: MenuEntry[] = [
	command('build.bank-from'),
	command('build.array-from'),
	command('edit.delete'),
	separator,
	command('board.from-zone'),
	{
		type: 'submenu',
		label: 'Board',
		visible: (context) => {
			const node = context.editor.doc.nodes.find((candidate) => candidate.id === context.nodeIds[0]);
			return !!node && context.nodeIds.length === 1 && !!boardStatus(context.editor.doc, node, boardUnits());
		},
		items: [command('board.show')],
		itemsFor: boardEntries
	},
	separator,
	command('edit.copy'),
	command('edit.cut'),
	command('edit.duplicate'),
	command('edit.group'),
	command('edit.ungroup'),
	separator,
	command('arrange.front'),
	command('arrange.back'),
	command('arrange.forward'),
	command('arrange.backward'),
	separator,
	command('transform.flip-h'),
	command('transform.flip-v'),
	separator,
	command('edit.lock'),
	separator,
	command('component.replace'),
	command('component.save'),
	command('component.detach')
];

export const WIRE_MENU: MenuEntry[] = [
	command('edit.delete'),
	separator,
	command('wire.bundle'),
	command('wire.connect-ac'),
	command('wire.unbundle'),
	command('wire.remove-from-bundle'),
	command('wire.splice'),
	command('wire.add-bend'),
	command('wire.clear-bends'),
	separator,
	command('wire.add-parallel')
];

export const CANVAS_MENU: MenuEntry[] = [command('edit.undo'), command('edit.paste')];

/** What the small + on a hovered wire offers. */
export const WIRE_PICKER_MENU: MenuEntry[] = [command('wire.splice'), command('wire.add-bend'), command('wire.add-parallel')];

export interface NodePill {
	label: string;
	run: (context: CommandContext) => void;
}

function buildFrom(kind: 'buildBank' | 'buildArray'): NodePill['run'] {
	return (context) => {
		const [seedNodeId] = context.nodeIds;
		context.ui.openDialog(seedNodeId ? { kind, seedNodeId } : { kind });
	};
}

const CALCULATOR_PILLS: Record<string, NodePill> = {
	inverter: { label: 'Size this inverter', run: openCalculator('inverter-sizer') },
	'inverter-charger': { label: 'Size this inverter charger', run: openCalculator('inverter-sizer') },
	battery: { label: 'Build battery bank', run: buildFrom('buildBank') },
	solarPanel: { label: 'Build solar array', run: buildFrom('buildArray') },
	solar: { label: 'Size this MPPT', run: openCalculator('solar-array-sizer') },
	dcdc: { label: 'Size this charger', run: openCalculator('dc-dc-charger-sizer') },
	charger: { label: 'Charge time', run: openCalculator('shore-power-calculator') }
};

/** The action pills beside a hovered or selected component. Later features add theirs here. */
export function nodePills(node: DiagramNode): NodePill[] {
	if (node.componentId === 'generic-connector') return [{ label: 'Set connector type', run: (context) => context.ui.openDialog({ kind: 'setConnector', nodeId: node.id }) }];
	const calculator = CALCULATOR_PILLS[node.type];
	return calculator ? [calculator] : [];
}
