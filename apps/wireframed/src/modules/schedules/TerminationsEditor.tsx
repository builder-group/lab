import { inputClass } from '@/components/ui';
import type { CatalogPort } from '@/modules/catalog';
import { connectorChoices, wireRules } from '@/modules/diagram/ports';
import type { DiagramDoc, DiagramWire } from '@/modules/diagram/types';
import { connectorLabel, terminationOf, wireDirection, type Termination } from '@/modules/exports/schedules';
import { setPortTermination } from './edits';

// The Terminations cell: what's on each end of a cable. It
// changes the port, so the drawing and every other cable on that port follow.

function End(props: { side: string; end: { node: DiagramDoc['nodes'][number] | undefined; port: CatalogPort | undefined }; imperial: boolean; onChange: (nodeId: string, portId: string, termination: Termination) => void }) {
	const { side, end, imperial, onChange } = props;
	const { node, port } = end;
	if (!node || !port) {
		return (
			<div>
				<p className="text-muted-foreground mb-1 font-medium">{side}</p>
				<p className="text-muted-foreground">This end is no longer connected.</p>
			</div>
		);
	}
	const label = `${side}: ${node.label}`;
	const termination = terminationOf(node, port);
	const studs = wireRules.terminations.studs[imperial ? 'imperial' : 'metric'];
	const hasStud = wireRules.terminations.withStud.includes(termination.connectorType);
	const change = (next: Termination) => onChange(node.id, port.id, next);
	return (
		<div className="space-y-1.5">
			<p className="text-muted-foreground truncate font-medium">{label}</p>
			<select
				aria-label={`${label} connector`}
				className={inputClass}
				value={termination.connectorType}
				onChange={(event) => {
					const connectorType = event.target.value;
					const { studSize, ...rest } = termination;
					// A connector with a stud always has one, as the part's own end does.
					change({ ...rest, connectorType, ...(wireRules.terminations.withStud.includes(connectorType) ? { studSize: studSize || studs.default } : {}) });
				}}
			>
				{connectorChoices(termination.connectorType).map((type) => (
					<option key={type} value={type}>
						{type === 'none' ? 'No connector' : connectorLabel(type)}
					</option>
				))}
			</select>
			{hasStud ? (
				<select aria-label={`${label} stud size`} className={inputClass} value={termination.studSize || studs.default} onChange={(event) => change({ ...termination, studSize: event.target.value })}>
					{studs.groups.map((group) => (
						<optgroup key={group.system} label={group.label}>
							{group.sizes.map((size) => {
								const lug = studs.lugs[size as keyof typeof studs.lugs];
								return (
									<option key={size} value={size}>
										{lug ? `${size} stud · ${lug} lug` : size}
									</option>
								);
							})}
						</optgroup>
					))}
				</select>
			) : null}
			<label className="flex items-center gap-2">
				<input type="checkbox" aria-label={`${label} heat shrink`} checked={termination.heatshrink === 'yes'} onChange={(event) => change({ ...termination, heatshrink: event.target.checked ? 'yes' : 'no' })} />
				Heat shrink
			</label>
		</div>
	);
}

export function TerminationsEditor(props: { doc: DiagramDoc; wire: DiagramWire; imperial: boolean; onChange: (change: (doc: DiagramDoc) => DiagramDoc) => void }) {
	const { doc, wire, imperial, onChange } = props;
	const { from, to } = wireDirection(doc, wire);
	const change = (nodeId: string, portId: string, termination: Termination) => onChange((current) => setPortTermination(current, nodeId, portId, termination));
	return (
		<>
			<End side="From" end={from} imperial={imperial} onChange={change} />
			<div className="border-border border-t pt-3">
				<End side="To" end={to} imperial={imperial} onChange={change} />
			</div>
		</>
	);
}
