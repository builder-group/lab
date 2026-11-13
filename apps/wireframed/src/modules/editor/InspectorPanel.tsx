import React from 'react';
import type { NoticeAction } from './DiagramCanvas';
import { calculatorShortcut } from '@/modules/calculators/shortcuts';
import { Button, CommitInput, Field } from '@/components/ui';
import { BoardNodeSection } from '@/modules/board-layout/BoardNodeSection';
import { loadComponentLibrary, type ComponentLibrary } from '@/modules/catalog';
import {
	bundlesOf,
	duplicateNodes,
	flipNodes,
	removeItems,
	rotateNodes,
	setLocked,
	updateNode,
	type DiagramNode,
	type DiagramWire
} from '@/modules/diagram';
import { bundleWires, componentCapabilities } from '@/modules/engine';
import { BOARD_COMPONENT_ID, bundleRefusal, jointFamily, PANEL_ID } from '@/modules/diagram';
import { BoardDevicesEditor } from './sections/BoardSection';
import { OpenBoardDevicesEditor, RailModulesEditor } from './sections/OpenBoardSection';
import { moveInspectorSection, panelWheelGesture } from './panelWheel';
import { ClassifySection, isCustomComponent } from './sections/ClassifySection';
import { CoverSection, hasCover } from './sections/CoverSection';
import { DisplaySection } from './sections/DisplaySection';
import { FuseSlotsEditor, hasFuseSlots } from './sections/FuseSlotsSection';
import { JointSection } from './sections/JointSection';
import { ModelSection, PolaritySection } from './sections/ModelSection';
import { PortsEditor } from './sections/PortsSection';
import { PropertiesEditor } from './sections/PropertiesSection';
import { SaveSection } from './sections/SaveSection';
import { CustomImageSection, LineSection, PictureSection, ShapeStyleSection } from './sections/ShapeSection';
import { useCollapsedSections } from './sections/shared';
import { SizeSection } from './sections/SizeSection';
import { TextSection } from './sections/TextSection';
import { ZoneSection } from './sections/ZoneSection';
import { DiagramChecks, type IssueActions } from './ValidationPanel';
import type { EditorDialog } from './commands';
import { EMPTY_SELECTION, selectNodes } from './selection';
import { BundleInspector, PortWiringSection, WireInspector } from './WireInspector';
import type { DiagramEditor } from './useDiagramEditor';

// Internal drawing flags from the catalog, not meaningful to edit by hand.
const HIDDEN_DATA_KEYS = new Set([
	'switchTopology',
	'isBranded',
	'seriesAllowed',
	'socketStyle',
	'componentId',
	'brand',
	'category',
	'fontColor',
	'fontSize',
	'fillColor',
	'label',
	'rating',
	'groupId',
	'zIndex',
	'lineEndX',
	'lineEndY',
	'shapeAspect',
	'imageData',
	'labelPositionOverride',
	'customImage',
	'customBrand',
	'classifiedArchetype',
	'polarity',
	'showLabel',
	'showSubtitle',
	'showBrand',
	'labelFontSizePx',
	'labelFontSize',
	'metadataFontSize',
	'labelRotation',
	'strokeColor',
	'strokeWidth',
	'strokeStyle',
	'opacity',
	'textAlign',
	'attachedToId',
	'dinGeometry',
	'autoZone',
	'plugHalf',
	'brandShape',
	'main-switch',
	'rcd',
	'width',
	'height'
]);

const toTitle = (key: string): string =>
	key
		.replaceAll('-', ' ')
		.replace(/^./, (letter) => letter.toUpperCase())
		.replace(/\b(dc|ac|pv|voc|vmp|isc|imp)\b/gi, (word) => word.toUpperCase());

export const InspectorPanel = React.memo(function InspectorPanel(props: {
	editor: DiagramEditor;
	onSavedPart: () => void;
	onNotice: (message: string, action?: NoticeAction) => void;
	onOpenDialog?: (dialog: EditorDialog) => void;
	issueActions: IssueActions;
}) {
	const { editor, onSavedPart, onNotice, onOpenDialog, issueActions } = props;
	const panelRef = React.useRef<HTMLElement>(null);
	React.useEffect(() => {
		const panel = panelRef.current;
		if (!panel) return;
		const onWheel = panelWheelGesture(
			{
				height: () => panel.clientHeight,
				isAtEnd: (dy) => (dy > 0 ? panel.scrollTop + panel.clientHeight >= panel.scrollHeight - 1 : panel.scrollTop <= 0)
			},
			(direction) => moveInspectorSection(panel, direction)
		);
		const handle = (event: WheelEvent) => {
			if (onWheel(event)) event.preventDefault();
		};
		panel.addEventListener('wheel', handle, { passive: false });
		return () => panel.removeEventListener('wheel', handle);
	}, []);
	const { doc, selection } = editor;
	const selectedNodes = doc.nodes.filter((node) => selection.nodeIds.includes(node.id));
	const selectedWires = doc.wires.filter((wire) => selection.wireIds.includes(wire.id));
	const [firstWire] = selectedWires;
	const [firstNode] = selectedNodes;
	const selectedBundle = selectedWires.length > 1 && firstWire?.bundleId ? bundlesOf(doc).get(firstWire.bundleId) : undefined;
	const isWholeBundle = !!selectedBundle && selectedBundle.wireIds.length === selectedWires.length && selectedWires.every((wire) => wire.bundleId === firstWire?.bundleId);

	let content: React.ReactNode;
	if (selectedNodes.length === 1 && firstNode) {
		content = <NodeInspector key={firstNode.id} editor={editor} node={firstNode} onSavedPart={onSavedPart} onNotice={onNotice} />;
	} else if (selectedNodes.length > 1) {
		content = <MultiInspector editor={editor} count={selectedNodes.length} />;
	} else if (selectedBundle && isWholeBundle) {
		content = <BundleInspector key={selectedBundle.id} editor={editor} bundle={selectedBundle} onNotice={onNotice} />;
	} else if (selectedWires.length > 1) {
		content = <MultiWireInspector editor={editor} wires={selectedWires} onNotice={onNotice} />;
	} else if (firstWire) {
		content = <WireInspector key={firstWire.id} editor={editor} wire={firstWire} onNotice={onNotice} onOpenDialog={onOpenDialog} />;
	} else {
		content = <DiagramChecks editor={editor} actions={issueActions} />;
	}
	return (
		<aside ref={panelRef} aria-label="Inspector" className="border-border bg-card w-80 shrink-0 overflow-y-auto border-l">
			{content}
		</aside>
	);
});

function PanelHeading(props: { children: React.ReactNode }) {
	return <h2 className="font-display mb-3 text-sm font-semibold">{props.children}</h2>;
}

function NodeActions(props: { editor: DiagramEditor }) {
	const { editor } = props;
	const { selection, apply, setSelection, doc } = editor;
	const isLocked = doc.nodes.filter((node) => selection.nodeIds.includes(node.id)).every((node) => node.data.locked === true);
	return (
		<div className="flex flex-wrap gap-2">
			<Button title="Rotate (R)" onClick={() => apply((current) => rotateNodes(current, selection.nodeIds))}>
				Rotate
			</Button>
			<Button onClick={() => apply((current) => flipNodes(current, selection.nodeIds, 'horizontal'))}>Flip H</Button>
			<Button onClick={() => apply((current) => flipNodes(current, selection.nodeIds, 'vertical'))}>Flip V</Button>
			<Button title="Lock (K)" aria-pressed={isLocked} onClick={() => apply((current) => setLocked(current, selection.nodeIds, 'toggle'))}>
				{isLocked ? 'Unlock' : 'Lock'}
			</Button>
			<Button
				onClick={() => {
					const result = duplicateNodes(doc, selection.nodeIds);
					apply(() => result.doc);
					setSelection(selectNodes(result.newNodeIds));
				}}
			>
				Duplicate
			</Button>
			<Button
				variant="danger"
				onClick={() => {
					apply((current) => removeItems(current, selection.nodeIds, []));
					setSelection(EMPTY_SELECTION);
				}}
			>
				Delete
			</Button>
		</div>
	);
}

function MultiInspector(props: { editor: DiagramEditor; count: number }) {
	return (
		<div className="p-4">
			<PanelHeading>{props.count} components selected</PanelHeading>
			<NodeActions editor={props.editor} />
		</div>
	);
}

function MultiWireInspector(props: { editor: DiagramEditor; wires: DiagramWire[]; onNotice: (message: string) => void }) {
	const { editor, wires, onNotice } = props;
	const ids = wires.map((wire) => wire.id);
	return (
		<div className="space-y-3 p-4">
			<PanelHeading>{wires.length} wires selected</PanelHeading>
			<p className="text-muted-foreground text-sm">Shift-click to add or remove wires. Bundle them to run this set together as one loom.</p>
			<div className="flex flex-wrap gap-2">
				{wires.every((wire) => !wire.bundleId) ? (
					<Button
						onClick={() => {
							const next = bundleWires(editor.getDoc(), ids);
							if (next) {
								editor.apply(() => next);
								onNotice(`Bundled ${wires.length} wires`);
							} else {
								onNotice(bundleRefusal(editor.getDoc(), ids));
							}
						}}
					>
						Bundle {wires.length} wires
					</Button>
				) : null}
				<Button
					variant="danger"
					onClick={() => {
						editor.apply((current) => removeItems(current, [], ids));
						editor.setSelection(EMPTY_SELECTION);
					}}
				>
					Delete {wires.length} wires
				</Button>
			</div>
			<p className="text-muted-foreground text-xs">Click any wire on its own to go back to editing it.</p>
		</div>
	);
}

export interface NodeSectionProps {
	editor: DiagramEditor;
	node: DiagramNode;
	library: ComponentLibrary | null;
	onSavedPart: () => void;
	onNotice: (message: string, action?: NoticeAction) => void;
}

function IdentitySection(props: NodeSectionProps) {
	const { editor, node } = props;
	const ref = React.useRef<HTMLDivElement>(null);
	React.useEffect(() => {
		const focusLabel = () => ref.current?.querySelector('input')?.select();
		window.addEventListener('wireframe:focus-component-label', focusLabel);
		return () => window.removeEventListener('wireframe:focus-component-label', focusLabel);
	}, []);
	return (
		<div ref={ref}>
			<PanelHeading>Component</PanelHeading>
			{node.type === 'text' ? null : (
				<Field label="Label">
					<CommitInput value={node.label} onCommit={(label) => editor.apply((doc) => updateNode(doc, node.id, { label }))} />
				</Field>
			)}
			<p className="text-muted-foreground mt-2 text-xs capitalize">
				{node.brand} · {node.type}
			</p>
			{node.data.locked === true ? <p className="text-muted-foreground mt-1 text-xs">Locked. Press K to unlock it.</p> : null}
		</div>
	);
}

/** A model's or the engine's value for a property replaces the component's default. */
function editableDataFields(node: DiagramNode): [string, unknown][] {
	const decided = new Set(node.modelProperties?.map((property) => property.id));
	return Object.entries(node.data).filter(([key, value]) => {
		return !HIDDEN_DATA_KEYS.has(key) && !decided.has(key) && ['string', 'number'].includes(typeof value);
	});
}

function DataSection(props: NodeSectionProps) {
	const { editor, node } = props;
	return (
		<div className="space-y-2">
			{editableDataFields(node).map(([key, value]) => (
				<Field key={key} label={toTitle(key)}>
					<CommitInput
						type={typeof value === 'number' ? 'number' : 'text'}
						value={String(value)}
						onCommit={(next) =>
							editor.apply((doc) =>
								updateNode(doc, node.id, {
									data: { ...node.data, [key]: typeof value === 'number' ? Number(next) : next }
								})
							)
						}
					/>
				</Field>
			))}
		</div>
	);
}

export interface NodeSection {
	id: string;
	/** Set on sections long enough to be worth folding away. */
	title?: string;
	when?: (node: DiagramNode, library: ComponentLibrary | null) => boolean;
	Component: React.ComponentType<NodeSectionProps>;
}

const SHAPE_TYPES = new Set(['rect', 'circle', 'triangle']);
const NO_PORT_TYPES = new Set(['text', 'line', 'image', 'area']);

/**
 * What the inspector shows for one component, in order. Add a section with one entry here.
 * Each is reachable with Alt+[, Alt+] and Alt+1-9.
 */
export const NODE_SECTIONS: NodeSection[] = [
	{ id: 'identity', Component: IdentitySection },
	{
		id: 'calculator',
		when: (node) => calculatorShortcut(node) !== null,
		Component: (props) => {
			const shortcut = calculatorShortcut(props.node);
			if (!shortcut) return null;
			return (
				<button
					type="button"
					title={shortcut.title}
					className="border-border hover:bg-muted w-full rounded-md border px-2 py-1 text-left text-xs"
					onClick={() => window.dispatchEvent(new CustomEvent('wireframe:open-calculator', { detail: shortcut.slug }))}
				>
					{shortcut.label}
				</button>
			);
		}
	},
	{ id: 'board', Component: (props) => <BoardNodeSection editor={props.editor} node={props.node} onNotice={props.onNotice} /> },
	{ id: 'joints', when: (node) => jointFamily(node) !== null, Component: JointSection },
	{ id: 'model', when: (node, library) => !NO_PORT_TYPES.has(node.type) && !SHAPE_TYPES.has(node.type) && (library === null || library.models.length >= 0), Component: ModelSection },
	{ id: 'polarity', Component: PolaritySection },
	{ id: 'text', title: 'Text', when: (node) => node.type === 'text', Component: TextSection },
	{ id: 'classify', when: (node) => isCustomComponent(node), Component: ClassifySection },
	{ id: 'properties', title: 'Properties', when: (node) => !NO_PORT_TYPES.has(node.type) && !SHAPE_TYPES.has(node.type), Component: PropertiesEditor },
	{ id: 'picture', title: 'Image', when: (node) => node.type === 'image', Component: PictureSection },
	{ id: 'shape-style', title: 'Style', when: (node) => SHAPE_TYPES.has(node.type), Component: ShapeStyleSection },
	{ id: 'line-style', title: 'Line', when: (node) => node.type === 'line', Component: LineSection },
	{ id: 'zone', title: 'Zone', when: (node) => node.type === 'area', Component: ZoneSection },
	{ id: 'cover', when: (node) => hasCover(node.componentId), Component: CoverSection },
	{ id: 'devices', title: 'Devices', when: (node) => node.componentId === BOARD_COMPONENT_ID, Component: BoardDevicesEditor },
	{ id: 'open-board-devices', title: 'Devices', when: (node) => node.componentId === PANEL_ID, Component: OpenBoardDevicesEditor },
	{ id: 'rail-devices', title: 'Devices', when: (node) => node.componentId !== PANEL_ID && componentCapabilities(node.componentId).isDinRail, Component: RailModulesEditor },
	{ id: 'fuses', title: 'Fuses', when: (node) => hasFuseSlots(node), Component: FuseSlotsEditor },
	{ id: 'data', title: 'Details', when: (node) => editableDataFields(node).length > 0, Component: DataSection },
	{ id: 'custom-image', title: 'Custom image', when: (node) => isCustomComponent(node), Component: CustomImageSection },
	{ id: 'ports', title: 'Ports', when: (node) => SHAPE_TYPES.has(node.type) || !NO_PORT_TYPES.has(node.type), Component: PortsEditor },
	{ id: 'terminations', title: 'Terminations', when: (node) => node.ports.length > 0, Component: (props) => <PortWiringSection editor={props.editor} node={props.node} /> },
	{ id: 'size', title: 'Size', when: (node) => node.type !== 'text' && node.type !== 'line', Component: SizeSection },
	{ id: 'display', title: 'Display', when: (node) => !NO_PORT_TYPES.has(node.type), Component: DisplaySection },
	{ id: 'save', when: (node) => !NO_PORT_TYPES.has(node.type), Component: SaveSection },
	{ id: 'actions', Component: (props) => <NodeActions editor={props.editor} /> }
];

function NodeInspector(props: {
	editor: DiagramEditor;
	node: DiagramNode;
	onSavedPart: () => void;
	onNotice: (message: string) => void;
}) {
	const { editor, node, onSavedPart, onNotice } = props;
	const [library, setLibrary] = React.useState<ComponentLibrary | null>(null);
	const { isCollapsed, setCollapsed } = useCollapsedSections();

	React.useEffect(() => {
		if (!node.hasModels) return;
		let cancelled = false;
		loadComponentLibrary(node.componentId)
			.then((result) => {
				if (!cancelled) setLibrary(result);
			})
			.catch(() => {
				if (!cancelled) setLibrary(null);
			});
		return () => {
			cancelled = true;
		};
	}, [node.componentId, node.hasModels]);

	return (
		<div className="space-y-4 p-4">
			{NODE_SECTIONS.filter((section) => !section.when || section.when(node, library)).map(({ id, title, Component }) => (
				<section key={id} data-inspector-section={id}>
					{title ? (
						<details open={!isCollapsed(id)} onToggle={(event) => setCollapsed(id, !event.currentTarget.open)}>
							<summary className="text-muted-foreground mb-2 cursor-pointer text-xs font-semibold tracking-wide uppercase">{title}</summary>
							<Component editor={editor} node={node} library={library} onSavedPart={onSavedPart} onNotice={onNotice} />
						</details>
					) : (
						<Component editor={editor} node={node} library={library} onSavedPart={onSavedPart} onNotice={onNotice} />
					)}
				</section>
			))}
		</div>
	);
}

