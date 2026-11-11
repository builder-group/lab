import React from 'react';
import { cn } from '@/lib';
import { Button, Field, inputClass } from '@/components/ui';
import type { PaletteEntry } from '@/modules/catalog';
import {
	BOARD_DEVICE_TYPES,
	canAddDevice,
	defaultBoardDevices,
	deviceSummary,
	hasOwnWay,
	makeBoardDevice,
	MAX_BOARD_DEVICES,
	SPD_TYPES,
	TRIP_CURVES,
	wayNumbers,
	willFitMainSwitch,
	type BoardDeviceType,
	type BoardListDevice
} from './board';
import { Segmented, SectionLabel } from './BuilderParts';

export type BoardMode = 'simplified' | 'expanded' | 'empty';

const TYPE_LABELS: Record<BoardDeviceType, string> = { mcb: 'MCB', rcbo: 'RCBO', rcd: 'RCD', spd: 'Surge protector', isolator: 'Main switch' };

const COVER_NOTES = {
	on: { title: 'Cover on', note: 'Its devices only, as one simple block. Its ports are ready to wire.', now: "They're listed on the block, one way each.", empty: 'The block is placed with no devices. Add them any time from its Devices tab.' },
	off: { title: 'Cover off', note: 'Wire it yourself, and clip in any DIN component.', now: "We'll mount them on the rail and wire them up for you.", empty: 'The board is placed empty. Drag in breakers, RCDs, meters or any other DIN component and wire them yourself, or add them from its Devices tab.' }
} as const;

function DeviceEditor(props: { device: BoardListDevice; way: number | null; ownWay: boolean | undefined; onChange: (patch: Partial<BoardListDevice>) => void; onRemove: () => void; onDone: () => void }) {
	const { device, way, ownWay, onChange, onRemove, onDone } = props;
	const isBreaker = device.type === 'mcb' || device.type === 'rcbo';
	const hasResidual = device.type === 'rcd' || device.type === 'rcbo';
	return (
		<div className="bg-muted/40 space-y-2 p-3">
			<p className="text-xs font-medium">
				{way !== null ? `Way ${way} · ` : ''}
				{TYPE_LABELS[device.type]}
			</p>
			<div className="grid gap-2 sm:grid-cols-2">
				<Field label={isBreaker ? 'Circuit' : 'Name'}>
					<input className={inputClass} value={device.label} placeholder={isBreaker ? 'e.g. Sockets' : TYPE_LABELS[device.type]} onChange={(event) => onChange({ label: event.target.value })} />
				</Field>
				{device.type !== 'spd' ? (
					<Field label="Rating">
						<input className={inputClass} value={device.ratedCurrent ?? ''} placeholder="16 A" onChange={(event) => onChange({ ratedCurrent: event.target.value })} />
					</Field>
				) : null}
				{isBreaker ? (
					<Field label="Curve">
						<Segmented label="Trip curve" items={TRIP_CURVES.map((value) => ({ value, label: value }))} value={device.tripCurve ?? 'B'} onChange={(tripCurve) => onChange({ tripCurve })} />
					</Field>
				) : null}
				{hasResidual ? (
					<Field label="Residual">
						<input className={inputClass} value={device.residualCurrent ?? ''} placeholder="30 mA" onChange={(event) => onChange({ residualCurrent: event.target.value })} />
					</Field>
				) : null}
				{device.type === 'spd' ? (
					<Field label="Type">
						<Segmented label="Surge protector type" items={SPD_TYPES.map((value) => ({ value, label: value.replace('Type ', '') }))} value={device.spdType ?? 'Type 2'} onChange={(spdType) => onChange({ spdType })} />
					</Field>
				) : null}
			</div>
			{ownWay !== undefined ? (
				<label className="flex items-center justify-between gap-2 text-sm">
					<span>
						Own ports
						<span className="text-muted-foreground block text-xs">Feeds a circuit straight out, instead of feeding breakers.</span>
					</span>
					<input type="checkbox" checked={ownWay} onChange={(event) => onChange({ ownWay: event.target.checked })} />
				</label>
			) : null}
			<div className="flex justify-between">
				<Button variant="ghost" className="h-7 px-2 text-xs" onClick={onRemove}>
					Remove
				</Button>
				<Button className="h-7 px-2 text-xs" onClick={onDone}>
					Done
				</Button>
			</div>
		</div>
	);
}

/** The board builder: cover on or off, and what's fitted to start with. */
export function BoardDialog(props: {
	palette: PaletteEntry[];
	onPlace: (devices: BoardListDevice[], mode: BoardMode) => void;
	onClose: () => void;
}) {
	const { onPlace, onClose } = props;
	const dialogRef = React.useRef<HTMLDialogElement>(null);
	const [cover, setCover] = React.useState<'on' | 'off'>('on');
	const [addNow, setAddNow] = React.useState(true);
	const [devices, setDevices] = React.useState<BoardListDevice[]>(defaultBoardDevices);
	const [editing, setEditing] = React.useState<string | null>(null);
	const [isAdding, setIsAdding] = React.useState(false);
	const dragFrom = React.useRef<number | null>(null);

	React.useEffect(() => {
		dialogRef.current?.showModal();
	}, []);

	const ways = wayNumbers(devices);
	const update = (id: string, patch: Partial<BoardListDevice>) => setDevices((current) => current.map((device) => (device.id === id ? { ...device, ...patch } : device)));
	const move = (from: number, to: number) => {
		if (to < 0 || to >= devices.length || from === to) return;
		setDevices((current) => {
			const next = [...current];
			const [item] = next.splice(from, 1);
			if (item) next.splice(to, 0, item);
			return next;
		});
	};
	const add = (type: BoardDeviceType) => {
		const device = makeBoardDevice(type);
		setDevices((current) => [...current, device]);
		setEditing(device.id);
		setIsAdding(false);
	};
	const place = () => {
		onPlace(addNow ? devices : [], cover === 'on' ? 'simplified' : addNow ? 'expanded' : 'empty');
		dialogRef.current?.close();
	};

	return (
		<dialog ref={dialogRef} aria-labelledby="board-title" onClose={onClose} className="bg-card text-foreground m-auto max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-lg p-6 shadow-xl backdrop:bg-black/40">
			<h2 id="board-title" className="font-display mb-4 text-xl font-semibold">
				Add a distribution board
			</h2>
			<section className="mb-4">
				<SectionLabel>Cover</SectionLabel>
				<div className="grid gap-2 sm:grid-cols-2">
					{(['on', 'off'] as const).map((value) => (
						<button
							key={value}
							type="button"
							aria-pressed={cover === value}
							onClick={() => setCover(value)}
							className={cn('border-border hover:bg-muted rounded-md border p-3 text-left', cover === value && 'border-foreground bg-muted')}
						>
							<span className="block text-sm font-medium">{COVER_NOTES[value].title}</span>
							<span className="text-muted-foreground block text-xs">{COVER_NOTES[value].note}</span>
						</button>
					))}
				</div>
			</section>
			<section>
				<SectionLabel>Devices</SectionLabel>
				<label className="flex items-center justify-between gap-2 text-sm">
					<span>
						Add devices now
						<span className="text-muted-foreground block text-xs">{addNow ? COVER_NOTES[cover].now : 'Leave the board empty for now.'}</span>
					</span>
					<input
						type="checkbox"
						checked={addNow}
						onChange={(event) => {
							setAddNow(event.target.checked);
							setEditing(null);
						}}
					/>
				</label>
				{addNow ? (
					<>
						<ul aria-label="Devices on the board" className="border-border divide-border mt-2 divide-y rounded-md border">
							{devices.map((device, index) => (
								<li key={device.id}>
									{editing === device.id ? (
										<DeviceEditor
											device={device}
											way={ways[index] ?? null}
											ownWay={device.type === 'rcd' ? hasOwnWay(device, devices) : undefined}
											onChange={(patch) => update(device.id, patch)}
											onRemove={() => {
												setDevices((current) => current.filter((candidate) => candidate.id !== device.id));
												setEditing(null);
											}}
											onDone={() => setEditing(null)}
										/>
									) : (
										<div
											className="flex items-center gap-1"
											draggable
											onDragStart={() => {
												dragFrom.current = index;
											}}
											onDragOver={(event) => event.preventDefault()}
											onDrop={() => {
												if (dragFrom.current !== null) move(dragFrom.current, index);
												dragFrom.current = null;
											}}
										>
											<button
												type="button"
												aria-label={`Move ${device.label || TYPE_LABELS[device.type]}`}
												title="Drag to reorder, or use the arrow keys"
												className="text-muted-foreground cursor-grab px-2 py-2 text-xs"
												onKeyDown={(event) => {
													if (event.key === 'ArrowUp') {
														event.preventDefault();
														move(index, index - 1);
													} else if (event.key === 'ArrowDown') {
														event.preventDefault();
														move(index, index + 1);
													}
												}}
											>
												⠿
											</button>
											<button type="button" onClick={() => setEditing(device.id)} className="hover:bg-muted flex min-w-0 flex-1 items-center gap-2 py-2 pr-3 text-left text-sm">
												<span className="text-muted-foreground w-4 shrink-0 font-mono text-xs">{ways[index] ?? ''}</span>
												<span className="truncate">{device.label || TYPE_LABELS[device.type]}</span>
												<span className="text-muted-foreground ml-auto shrink-0 font-mono text-xs">{deviceSummary(device)}</span>
											</button>
										</div>
									)}
								</li>
							))}
							<li className="p-1">
								{isAdding ? (
									<div className="flex flex-wrap gap-1 p-1">
										{BOARD_DEVICE_TYPES.map((type) => (
											<Button key={type} className="h-7 px-2 text-xs" disabled={!canAddDevice(devices, type)} onClick={() => add(type)}>
												{TYPE_LABELS[type]}
											</Button>
										))}
									</div>
								) : (
									<Button variant="ghost" className="h-7 w-full text-xs" disabled={devices.length >= MAX_BOARD_DEVICES} onClick={() => setIsAdding(true)}>
										Add device
									</Button>
								)}
							</li>
						</ul>
						<p className="text-muted-foreground mt-2 text-xs">You can change them any time in the board's Devices tab.</p>
						{cover === 'off' && willFitMainSwitch(devices) ? <p className="text-muted-foreground mt-1 text-xs">The list has no main switch, so one is added to feed the board — check its rating.</p> : null}
						{cover === 'off' ? <p className="text-warning mt-1 text-xs">The wiring inside the board is generated from the device list and may not be correct. Always check the wiring before installation. Responsibility lies with the installer.</p> : null}
					</>
				) : (
					<p className="bg-muted/40 mt-2 rounded-md p-3 text-xs">{COVER_NOTES[cover].empty}</p>
				)}
			</section>
			<div className="mt-5 flex justify-end gap-2">
				<Button onClick={() => dialogRef.current?.close()}>Cancel</Button>
				<Button variant="primary" onClick={place}>
					Place board
				</Button>
			</div>
		</dialog>
	);
}
