import React from 'react';
import { cn } from '@/lib';
import { Button, CommitInput, inputClass } from '@/components/ui';
import {
	BOARD_DEVICE_LABELS,
	BOARD_DEVICE_TYPES,
	boardDevicesOf,
	canAddDevice,
	DEVICE_POLES,
	feedsOwnWay,
	MAX_BOARD_DEVICES,
	newBoardDevice,
	RCD_TYPES,
	setBoardDevices,
	SPD_TYPES,
	TRIP_CURVES,
	wayNumbers,
	type BoardDevice,
	type BoardDeviceType
} from '@/modules/diagram';
import type { NodeSectionProps } from '../InspectorPanel';
import { GripIcon, SectionLabel } from './shared';
import { useRowReorder } from './useRowReorder';

const unitFor = (value: string, unit: string): string => {
	const trimmed = value.trim();
	return /^\d+(\.\d+)?$/.test(trimmed) ? `${trimmed} ${unit}` : trimmed;
};

function DeviceSelect(props: { label: string; value: string; options: string[]; format?: (option: string) => string; onChange: (value: string) => void }) {
	const { label, value, options, format, onChange } = props;
	return (
		<label className="block text-xs">
			<span className="text-muted-foreground mb-0.5 block">{label}</span>
			<select aria-label={label} className={cn(inputClass, 'h-7 text-xs')} value={value} onChange={(event) => onChange(event.target.value)}>
				{options.map((option) => (
					<option key={option} value={option}>
						{format ? format(option) : option}
					</option>
				))}
			</select>
		</label>
	);
}

/** A device list's rows: each device's figures, removing one, and adding more. Dragging is offered when the list can reorder. */
export function DeviceRows(props: {
	devices: BoardDevice[];
	onPatch: (index: number, change: Partial<BoardDevice>) => void;
	onRemove: (index: number) => void;
	onAdd: (type: BoardDeviceType) => void;
	onMove?: (from: number, to: number) => void;
	labelPlaceholder?: (index: number) => string | undefined;
	ownWays?: boolean;
}) {
	const { devices, onPatch: patch, onRemove, onAdd, onMove, labelPlaceholder, ownWays } = props;
	const ways = wayNumbers(devices);
	const { listRef, dragging, handleProps, gapAt } = useRowReorder(devices.length, (from, to) => onMove?.(from, to));
	const gap = (index: number) => (gapAt(index) ? <div aria-hidden data-reorder-gap className="bg-primary h-0.5" /> : null);
	return (
		<div ref={listRef} className="space-y-2">
			{devices.map((device, index) => (
				<React.Fragment key={device.id}>
					{gap(index)}
					<div data-reorder-row className={cn('border-border space-y-1 rounded-md border p-2', dragging === index && 'opacity-50')}>
						<div className="flex items-center gap-1">
							{onMove ? (
								<button type="button" {...handleProps(index)} aria-label={`Move ${device.label || BOARD_DEVICE_LABELS[device.type]}`} title="Drag to reorder" className="text-muted-foreground hover:text-foreground shrink-0 cursor-grab touch-none">
									<GripIcon />
								</button>
							) : null}
							{ways[index] !== null ? <span title="Way" className="bg-muted rounded px-1 font-mono text-xs">{ways[index]}</span> : null}
							<span className="bg-primary/10 text-primary rounded px-1 text-xs font-medium">{BOARD_DEVICE_LABELS[device.type]}</span>
							<CommitInput aria-label={`${BOARD_DEVICE_LABELS[device.type]} circuit`} className="h-7 text-xs" placeholder={labelPlaceholder?.(index) ?? 'Circuit (e.g. Sockets)'} value={device.label} onCommit={(label) => patch(index, { label })} />
							<button type="button" title="Remove" aria-label={`Remove ${BOARD_DEVICE_LABELS[device.type]}`} className="text-muted-foreground hover:text-destructive shrink-0 text-xs" onClick={() => onRemove(index)}>
								Remove
							</button>
						</div>
						<div className="grid grid-cols-2 gap-1">
							{device.type !== 'spd' ? (
								<label className="block text-xs">
									<span className="text-muted-foreground mb-0.5 block">Current</span>
									<CommitInput aria-label="Current" className="h-7 text-xs" placeholder="16 A" value={device.ratedCurrent ?? ''} onCommit={(value) => patch(index, { ratedCurrent: unitFor(value, 'A') })} />
								</label>
							) : null}
							{device.type === 'mcb' || device.type === 'rcbo' ? <DeviceSelect label="Trip curve" value={device.tripCurve ?? 'B'} options={TRIP_CURVES} onChange={(tripCurve) => patch(index, { tripCurve })} /> : null}
							{device.type === 'rcd' || device.type === 'rcbo' ? (
								<>
									<label className="block text-xs">
										<span className="text-muted-foreground mb-0.5 block">Residual</span>
										<CommitInput aria-label="Residual" className="h-7 text-xs" placeholder="30 mA" value={device.residualCurrent ?? ''} onCommit={(value) => patch(index, { residualCurrent: unitFor(value, 'mA') })} />
									</label>
									<DeviceSelect label="RCD type" value={device.rcdType ?? 'A'} options={RCD_TYPES} format={(option) => `Type ${option}`} onChange={(rcdType) => patch(index, { rcdType })} />
								</>
							) : null}
							{device.type === 'mcb' || device.type === 'rcd' || device.type === 'isolator' ? <DeviceSelect label="Poles" value={device.poles ?? 'Single'} options={DEVICE_POLES} onChange={(poles) => patch(index, { poles })} /> : null}
							{device.type === 'spd' ? <DeviceSelect label="SPD type" value={device.spdType ?? 'Type 2'} options={SPD_TYPES} onChange={(spdType) => patch(index, { spdType })} /> : null}
							{device.type === 'rcd' && ownWays ? (
								<label className="col-span-2 flex items-center justify-between gap-2 text-xs">
									<span className="text-muted-foreground">Own ports, to feed a circuit straight out instead of breakers</span>
									<input type="checkbox" aria-label="Own ports" checked={feedsOwnWay(device, devices)} onChange={(event) => patch(index, { ownWay: event.target.checked })} />
								</label>
							) : null}
						</div>
					</div>
				</React.Fragment>
			))}
			{gap(devices.length)}
			<div className="flex flex-wrap gap-1">
				{BOARD_DEVICE_TYPES.map((type) => (
					<Button key={type} className="h-7 px-2 text-xs" disabled={!canAddDevice(devices, type)} title={type === 'isolator' && !canAddDevice(devices, type) && devices.length < MAX_BOARD_DEVICES ? 'A board takes one main switch.' : undefined} onClick={() => onAdd(type)}>
						Add {BOARD_DEVICE_LABELS[type]}
					</Button>
				))}
			</div>
		</div>
	);
}

/** A board's devices, in rail order: add, remove, drag to reorder, and each one's figures. */
export function BoardDevicesEditor(props: NodeSectionProps) {
	const { editor, node } = props;
	const devices = boardDevicesOf(node);
	const commit = (next: BoardDevice[]) => editor.apply((doc) => setBoardDevices(doc, node.id, next));
	return (
		<div className="space-y-2">
			<SectionLabel>Devices</SectionLabel>
			<DeviceRows
				ownWays
				devices={devices}
				onPatch={(index, change) => commit(devices.map((device, position) => (position === index ? { ...device, ...change } : device)))}
				onRemove={(index) => commit(devices.filter((_, position) => position !== index))}
				onAdd={(type) => commit([...devices, newBoardDevice(type)])}
				onMove={(from, to) => {
					const next = [...devices];
					const [moved] = next.splice(from, 1);
					if (moved) next.splice(to, 0, moved);
					commit(next);
				}}
			/>
		</div>
	);
}
