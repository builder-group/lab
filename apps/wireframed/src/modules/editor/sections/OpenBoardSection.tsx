import React from 'react';
import { CommitInput } from '@/components/ui';
import { cn } from '@/lib';
import { loadPalette, type PaletteEntry } from '@/modules/catalog';
import { addOpenBoardModule, barPosition, barsAreWired, modulesOnBoard, modulesOnRail, openBoardDevices, railModuleInfo, removeSelection, setBoardBars, updateNode, updateOpenBoardDevice, type BarPosition, type DiagramDoc } from '@/modules/diagram';
import type { NodeSectionProps } from '../InspectorPanel';
import { DeviceRows } from './BoardSection';
import { SectionLabel } from './shared';

const BAR_CHOICES: { id: BarPosition; label: string }[] = [
	{ id: 'bottom', label: 'Bottom' },
	{ id: 'top', label: 'Top' },
	{ id: 'none', label: 'None' }
];

/** Where an open board's neutral and earth bars sit. */
function BarPositionControl(props: NodeSectionProps) {
	const { editor, node } = props;
	const doc = editor.getDoc();
	const current = barPosition(node.data);
	const isWired = barsAreWired(node, doc.wires);
	return (
		<div>
			<SectionLabel>Neutral and earth bars</SectionLabel>
			<div role="radiogroup" aria-label="Neutral and earth bars" className="border-border flex overflow-hidden rounded-md border text-xs">
				{BAR_CHOICES.map((choice) => {
					const isBlocked = choice.id === 'none' && isWired;
					return (
						<button
							key={choice.id}
							type="button"
							role="radio"
							aria-checked={current === choice.id}
							disabled={isBlocked}
							title={isBlocked ? 'Take the cables off the bars first' : undefined}
							className={cn('h-7 flex-1 disabled:opacity-40', current === choice.id ? 'bg-primary text-primary-foreground' : 'hover:bg-muted')}
							onClick={() => editor.apply((latest) => setBoardBars(latest, node.id, choice.id) ?? latest)}
						>
							{choice.label}
						</button>
					);
				})}
			</div>
		</div>
	);
}

/** An open board's modules as a list, the same one it had with the cover on. */
export function OpenBoardDevicesEditor(props: NodeSectionProps) {
	const { editor, node } = props;
	const doc = editor.getDoc();
	const [palette, setPalette] = React.useState<PaletteEntry[]>([]);
	React.useEffect(() => {
		loadPalette()
			.then(setPalette)
			.catch(() => setPalette([]));
	}, []);
	const listed = openBoardDevices(node, doc);
	const listedIds = new Set(listed.map((item) => item.module.id));
	const others = modulesOnBoard(node, doc).filter((module) => !listedIds.has(module.id));
	return (
		<div className="space-y-3">
			<BarPositionControl {...props} />
			<div className="space-y-2">
				<SectionLabel>Devices</SectionLabel>
				<DeviceRows
					devices={listed.map((item) => item.device)}
					labelPlaceholder={(index) => {
						const module = listed[index]?.module;
						return (module && railModuleInfo(module, node, doc)?.feeds) ?? undefined;
					}}
					onPatch={(index, change) => {
						const module = listed[index]?.module;
						if (module) editor.apply((latest: DiagramDoc) => updateOpenBoardDevice(latest, module.id, change));
					}}
					onRemove={(index) => {
						const module = listed[index]?.module;
						if (module) editor.apply((latest: DiagramDoc) => removeSelection(latest, [module.id], []));
					}}
					onAdd={(type) => editor.apply((latest: DiagramDoc) => addOpenBoardModule(latest, node.id, type, palette) ?? latest)}
				/>
				{others.length > 0 ? <p className="text-muted-foreground text-xs">Also on the rail: {others.map((module) => module.label || module.componentId).join(', ')}.</p> : null}
			</div>
		</div>
	);
}

/** A bare DIN rail's modules, each with its way, rating and circuit name. */
export function RailModulesEditor(props: NodeSectionProps) {
	const { editor, node } = props;
	const doc = editor.getDoc();
	const modules = modulesOnRail(node, doc);
	if (modules.length === 0) return <p className="text-muted-foreground text-xs">Nothing is mounted yet. Drop a main switch, an RCD or MCBs onto the rail and each one is listed here.</p>;
	return (
		<div className="space-y-2">
			<SectionLabel>Devices</SectionLabel>
			{modules.map((module) => {
				const info = railModuleInfo(module, node, doc);
				if (!info) return null;
				return (
					<div key={module.id} className="border-border space-y-1 rounded-md border p-2 text-xs">
						<div className="flex items-center gap-1">
							<span title="Way" className="bg-muted rounded px-1 font-mono">
								{info.way}
							</span>
							<span className="min-w-0 flex-1 truncate">{module.label}</span>
							{info.rating ? <span className="text-muted-foreground shrink-0 font-mono">{info.rating}</span> : null}
						</div>
						<label className="flex items-center gap-2">
							<span className="text-muted-foreground shrink-0">Circuit</span>
							<CommitInput aria-label={`Circuit for ${module.label}`} className="h-7 text-xs" placeholder={info.feeds ?? `Way ${info.way}`} value={String(module.data['circuitLabel'] ?? '')} onCommit={(circuitLabel) => editor.apply((latest: DiagramDoc) => updateNode(latest, module.id, { data: { ...module.data, circuitLabel } }))} />
						</label>
					</div>
				);
			})}
		</div>
	);
}
