import React from 'react';
import { cn } from '@/lib';
import { Button, CommitInput, Field, inputClass } from '@/components/ui';
import { componentTables, type CatalogPort, type PortSide } from '@/modules/catalog';
import {
	addPortOnSide,
	listCustomPortTypes,
	movePortInList,
	portColor,
	portTakesNumber,
	portTypeInfo,
	portTypeNames,
	refreshCustomPortType,
	removePort,
	rolesForPortType,
	saveCustomPortType,
	setNodeData,
	setNodePorts,
	withCustomPortType,
	withPortLabel,
	withPortOrdinal,
	withPortRole,
	withPortType,
	type CustomPortType
} from '@/modules/diagram';
import type { NodeSectionProps } from '../InspectorPanel';
import { DialogFrame, GripIcon, SectionLabel, ToggleRow } from './shared';

const SIDES: PortSide[] = ['left', 'right', 'top', 'bottom'];
const SERIES_TYPES = new Set(['battery', 'solarPanel', 'appliance', 'light', 'custom']);
const NEW_TYPE = '__new__';
const EDIT_TYPE = '__edit__';
const CUSTOM_PREFIX = 'custom:';
const DEFAULT_PORT_COLOUR = '#7c3aed';

const roleInfo = componentTables.portRoles as Record<string, { label: string; caption: string; meaning: string }>;

function typeGroups(): { label: string; types: string[] }[] {
	const groups = new Map<string, string[]>();
	for (const type of portTypeNames) {
		if (type === 'OPEN') continue;
		const domain = portTypeInfo(type)?.domain ?? 'Other';
		groups.set(domain, [...(groups.get(domain) ?? []), type]);
	}
	return [...groups.entries()].map(([label, types]) => ({ label, types }));
}

export function CustomPortDialog(props: { editing: CustomPortType | null; onSave: (type: CustomPortType) => void; onClose: () => void }) {
	const { editing, onSave, onClose } = props;
	const [name, setName] = React.useState(editing?.name ?? '');
	const [color, setColor] = React.useState(editing?.color ?? DEFAULT_PORT_COLOUR);
	return (
		<DialogFrame
			title={editing ? 'Edit port type' : 'New port type'}
			description={editing ? 'Changes apply to every port using this type, on every diagram.' : "Saved to your library and available on every diagram. Wires to it aren't auto-sized. Set a size by hand if you need one."}
			onClose={onClose}
			width="max-w-sm"
		>
			<div className="space-y-3">
				<Field label="Name">
					<input aria-label="Name" className={inputClass} placeholder="e.g. Ign. control" value={name} onChange={(event) => setName(event.target.value)} />
				</Field>
				<Field label="Colour">
					<input aria-label="Port colour" type="color" className="h-8 w-16" value={color} onChange={(event) => setColor(event.target.value)} />
				</Field>
				<div className="flex justify-end gap-2">
					<Button onClick={onClose}>Cancel</Button>
					<Button variant="primary" disabled={!name.trim()} onClick={() => onSave({ id: editing?.id ?? crypto.randomUUID(), name: name.trim(), color })}>
						{editing ? 'Save' : 'Create and use'}
					</Button>
				</div>
			</div>
		</DialogFrame>
	);
}

function PortRow(props: {
	port: CatalogPort;
	customTypes: CustomPortType[];
	onChange: (port: CatalogPort) => void;
	onRemove: () => void;
	onDragStart: (event: React.DragEvent) => void;
	onDragEnd: () => void;
	onTouchStart: (event: React.TouchEvent) => void;
	isMoving: boolean;
	onNewType: () => void;
	onEditType: (type: CustomPortType) => void;
}) {
	const { port, customTypes, onChange, onRemove, onDragStart, onDragEnd, onTouchStart, isMoving, onNewType, onEditType } = props;
	const roles = port.custom ? [] : rolesForPortType(port.type);
	const info = port.custom ? null : portTypeInfo(port.type);
	const customType = port.custom?.id ? customTypes.find((type) => type.id === port.custom?.id) : undefined;
	const value = port.custom?.id ? `${CUSTOM_PREFIX}${port.custom.id}` : port.type;
	return (
		<div data-port-row data-port-id={port.id} draggable onDragStart={onDragStart} onDragEnd={onDragEnd} onTouchStart={onTouchStart} className={cn('border-border bg-card cursor-grab space-y-1 rounded border p-1.5', isMoving && 'ring-primary opacity-60 ring-2')}>
			<div className="flex items-center gap-1">
				<span data-port-grip className="text-muted-foreground/50">
					<GripIcon />
				</span>
				<span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: port.custom?.color ?? portColor(port.type) }} />
				<select
					aria-label="Port type"
					title={port.custom ? `${port.custom.name}: your own port type. Its wires carry no conductor and are never sized.` : info ? `${info.label}: ${info.meaning}` : undefined}
					className={cn(inputClass, 'h-7 w-24 shrink-0 text-xs')}
					value={value}
					onChange={(event) => {
						const next = event.target.value;
						if (next === NEW_TYPE) onNewType();
						else if (next === EDIT_TYPE && customType) onEditType(customType);
						else if (next.startsWith(CUSTOM_PREFIX)) {
							const type = customTypes.find((candidate) => `${CUSTOM_PREFIX}${candidate.id}` === next);
							if (type) onChange(withCustomPortType(port, type));
						} else onChange(withPortType(port, next));
					}}
				>
					<option value="OPEN">Open</option>
					{typeGroups().map((group) => (
						<optgroup key={group.label} label={group.label}>
							{group.types.map((type) => (
								<option key={type} value={type}>
									{type}
								</option>
							))}
						</optgroup>
					))}
					{customTypes.length > 0 ? (
						<optgroup label="My port types">
							{customTypes.map((type) => (
								<option key={type.id} value={`${CUSTOM_PREFIX}${type.id}`}>
									{type.name}
								</option>
							))}
						</optgroup>
					) : null}
					<option value={NEW_TYPE}>New port type…</option>
					{customType ? <option value={EDIT_TYPE}>Edit {customType.name}…</option> : null}
				</select>
				<CommitInput aria-label="Port name" className="h-7 text-xs" placeholder={port.marking ?? 'Name'} value={port.label ?? ''} onCommit={(label) => onChange(withPortLabel(port, label))} />
				<button type="button" className="text-muted-foreground hover:text-destructive shrink-0 text-xs" aria-label="Remove port" title="Remove port" onClick={onRemove}>
					Remove
				</button>
			</div>
			<div className="flex items-center gap-1">
				<select
					aria-label="Role"
					disabled={roles.length === 0}
					title={port.role ? roleInfo[port.role]?.meaning : roles.length === 0 ? 'This port type takes no role: its type says all there is.' : 'No role set.'}
					className={cn(inputClass, 'h-7 min-w-0 flex-1 text-xs')}
					value={port.role ?? ''}
					onChange={(event) => onChange(withPortRole(port, event.target.value || undefined))}
				>
					<option value="">No role</option>
					{roles.map((role) => (
						<option key={role} value={role}>
							{roleInfo[role]?.label ?? role}
						</option>
					))}
				</select>
				{portTakesNumber(port) ? (
					<CommitInput
						aria-label="Number"
						type="number"
						className="h-7 w-14 text-xs"
						placeholder="No."
						value={port.ordinal === undefined ? '' : String(port.ordinal)}
						onCommit={(next) => {
							const parsed = Number.parseInt(next, 10);
							onChange(withPortOrdinal(port, Number.isFinite(parsed) && parsed >= 1 ? parsed : undefined));
						}}
					/>
				) : null}
			</div>
		</div>
	);
}

const LONG_PRESS_MS = 280;
const LONG_PRESS_SLOP_PX = 8;

/** Where a finger would drop a port row: the side under it, and the gap between rows. */
export function portDropAt(element: Element | null, clientY: number): { side: string; index: number } | null {
	const list = element?.closest<HTMLElement>('[data-port-side]');
	if (!list) return null;
	const rows = [...list.querySelectorAll('[data-port-row]')];
	const index = rows.findIndex((row) => clientY < row.getBoundingClientRect().top + row.getBoundingClientRect().height / 2);
	return { side: list.dataset['portSide'] as string, index: index < 0 ? rows.length : index };
}

/** Touch has no drag and drop, so holding a port row picks it up. */
function usePortLongPress(onMove: (portId: string, side: string, index: number) => void) {
	const [movingId, setMovingId] = React.useState<string | null>(null);
	const onMoveRef = React.useRef(onMove);
	React.useLayoutEffect(() => {
		onMoveRef.current = onMove;
	});
	const stopRef = React.useRef<(() => void) | null>(null);
	React.useEffect(() => () => stopRef.current?.(), []);

	const start = (event: React.TouchEvent, portId: string) => {
		if (event.touches.length !== 1 || (event.target as Element).closest('input, select, button')) return;
		stopRef.current?.();
		const first = event.touches[0] as React.Touch;
		const startX = first.clientX;
		const startY = first.clientY;
		let isActive = false;
		let drop: { side: string; index: number } | null = null;
		const timer = window.setTimeout(() => {
			isActive = true;
			setMovingId(portId);
			try {
				navigator.vibrate?.(15);
			} catch {
				// Not every device can buzz.
			}
		}, LONG_PRESS_MS);
		const move = (next: TouchEvent) => {
			const touch = next.touches[0];
			if (!touch) return;
			if (!isActive) {
				if (Math.abs(touch.clientX - startX) > LONG_PRESS_SLOP_PX || Math.abs(touch.clientY - startY) > LONG_PRESS_SLOP_PX) stop();
				return;
			}
			next.preventDefault();
			drop = portDropAt(document.elementFromPoint(touch.clientX, touch.clientY), touch.clientY) ?? drop;
		};
		const end = () => {
			if (isActive && drop) onMoveRef.current(portId, drop.side, drop.index);
			stop();
		};
		const stop = () => {
			window.clearTimeout(timer);
			document.removeEventListener('touchmove', move);
			document.removeEventListener('touchend', end);
			document.removeEventListener('touchcancel', stop);
			stopRef.current = null;
			setMovingId(null);
		};
		stopRef.current = stop;
		document.addEventListener('touchmove', move, { passive: false });
		document.addEventListener('touchend', end);
		document.addEventListener('touchcancel', stop);
	};
	return { movingId, start };
}

/** Every port on a part, by side: type, name, role, number, order, and your own port types. */
export function PortsEditor(props: NodeSectionProps) {
	const { editor, node } = props;
	const [customTypes, setCustomTypes] = React.useState<CustomPortType[]>([]);
	const [creatingFor, setCreatingFor] = React.useState<string | null>(null);
	const [editingType, setEditingType] = React.useState<CustomPortType | null>(null);
	const [dragPortId, setDragPortId] = React.useState<string | null>(null);
	const [dropAt, setDropAt] = React.useState<{ side: CatalogPort['side']; index: number } | null>(null);
	React.useEffect(() => {
		listCustomPortTypes()
			.then(setCustomTypes)
			.catch(() => setCustomTypes([]));
	}, []);
	const commit = (ports: CatalogPort[]) => editor.apply((doc) => setNodePorts(doc, node.id, ports));
	const touchMove = usePortLongPress((portId, side, index) => commit(movePortInList(node, portId, side as CatalogPort['side'], index)));
	const replacePort = (next: CatalogPort) => commit(node.ports.map((port) => (port.id === next.id ? next : port)));
	const dropIndex = (container: HTMLElement, clientY: number): number => {
		const rows = [...container.querySelectorAll('[data-port-row]')];
		const index = rows.findIndex((row) => clientY < row.getBoundingClientRect().top + row.getBoundingClientRect().height / 2);
		return index < 0 ? rows.length : index;
	};
	const gap = (side: CatalogPort['side'], index: number) => (dropAt?.side === side && dropAt.index === index ? <div aria-hidden data-port-gap className="bg-primary mx-1 h-0.5" /> : null);
	return (
		<div className="space-y-2">
			{SERIES_TYPES.has(node.type) ? (
				<ToggleRow label="Allow series wiring" checked={node.data['seriesAllowed'] === true} onChange={(checked) => editor.apply((doc) => setNodeData(doc, node.id, { seriesAllowed: checked }))} />
			) : null}
			{SIDES.map((side) => {
				const ports = node.ports.filter((port) => port.side === side);
				return (
					<div key={side}>
						<div className="flex items-center justify-between">
							<SectionLabel>
								<span className="capitalize">{side}</span>
							</SectionLabel>
							<button type="button" title={`Add port on ${side}`} aria-label={`Add port on ${side}`} className="text-primary text-xs" onClick={() => commit(addPortOnSide(node, side))}>
								Add
							</button>
						</div>
						<div
							data-port-side={side}
							className="min-h-6 space-y-1"
							onDragOver={(event) => {
								if (!dragPortId) return;
								event.preventDefault();
								event.dataTransfer.dropEffect = 'move';
								setDropAt({ side, index: dropIndex(event.currentTarget, event.clientY) });
							}}
							onDrop={(event) => {
								if (!dragPortId) return;
								event.preventDefault();
								commit(movePortInList(node, dragPortId, side, dropIndex(event.currentTarget, event.clientY)));
								setDragPortId(null);
								setDropAt(null);
							}}
						>
							{ports.length === 0 ? <p className="text-muted-foreground text-xs">{dragPortId ? 'Drop here' : 'No ports'}</p> : null}
							{ports.map((port, index) => (
								<React.Fragment key={port.id}>
									{gap(side, index)}
									<PortRow
										port={port}
										customTypes={customTypes}
										onChange={replacePort}
										onRemove={() => commit(removePort(node, port.id))}
										onDragStart={(event) => {
											event.dataTransfer.effectAllowed = 'move';
											event.dataTransfer.setData('text/plain', port.id);
											event.dataTransfer.setDragImage(event.currentTarget, (event.currentTarget as HTMLElement).offsetWidth / 2, (event.currentTarget as HTMLElement).offsetHeight / 2);
											setDragPortId(port.id);
											setDropAt({ side, index });
										}}
										onDragEnd={() => {
											// Let go outside a list, it lands at the last gap shown.
											if (dragPortId && dropAt) commit(movePortInList(node, dragPortId, dropAt.side, dropAt.index));
											setDragPortId(null);
											setDropAt(null);
										}}
										onTouchStart={(event) => touchMove.start(event, port.id)}
										isMoving={touchMove.movingId === port.id || dragPortId === port.id}
										onNewType={() => setCreatingFor(port.id)}
										onEditType={setEditingType}
									/>
								</React.Fragment>
							))}
							{ports.length > 0 ? gap(side, ports.length) : null}
						</div>
					</div>
				);
			})}
			{creatingFor || editingType ? (
				<CustomPortDialog
					editing={editingType}
					onClose={() => {
						setCreatingFor(null);
						setEditingType(null);
					}}
					onSave={(type) => {
						saveCustomPortType(type)
							.then(() => listCustomPortTypes())
							.then(setCustomTypes)
							.catch((cause: Error) => props.onNotice(cause.message));
						if (creatingFor) {
							const port = node.ports.find((candidate) => candidate.id === creatingFor);
							if (port) replacePort(withCustomPortType(port, type));
						}
						if (editingType) editor.apply((doc) => refreshCustomPortType(doc, type));
						setCreatingFor(null);
						setEditingType(null);
					}}
				/>
			) : null}
		</div>
	);
}
