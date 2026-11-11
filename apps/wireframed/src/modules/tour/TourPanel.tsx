import React from 'react';
import { Button } from '@/components/ui';
import { cn } from '@/lib';
import type { DiagramDoc } from '@/modules/diagram/types';
import { formatWireSize, sizeWire, validateDiagram, type CableSizing } from '@/modules/engine';
import { runWireIds } from '@/modules/schedules/edits';
import type { Selection } from '@/modules/editor/selection';
import {
	batteryFuseTarget,
	cableTarget,
	clearTourOffer,
	isTourOffered,
	markDone,
	newTourRecord,
	nextTask,
	readTourLevel,
	readTourRecord,
	runMetres,
	TOUR_ORDER,
	TOUR_TASKS,
	writeTourLevel,
	writeTourRecord,
	type TourLevel,
	type TourRecord,
	type TourTask
} from './tour';

export interface TourSpotlight {
	nodeIds: string[];
	wireIds: string[];
}

const LEVELS: { id: TourLevel; title: string; detail: string }[] = [
	{ id: 'diy', title: "I'm a DIYer", detail: 'Explain the electrics as we go' },
	{ id: 'pro', title: "I'm a professional", detail: 'Show me the app and the working, skip the basics' }
];

const round = (value: number | null | undefined): string => (value === null || value === undefined ? '' : String(Math.round(value * 10) / 10));

function FuseWorking(props: { doc: DiagramDoc; fuseId: string; rating: string; size: string; carries: string }) {
	const { doc, fuseId, rating, size, carries } = props;
	const property = doc.nodes.find((node) => node.id === fuseId)?.modelProperties?.find((candidate) => candidate.id === 'rated-current' || candidate.id.startsWith('rated-current-'));
	const calc = (property as { calculationInfo?: { ratedCurrent?: number; calculatedMin?: number; multiplier?: number; multiplierLabel?: string; source?: string; sourceBreakdown?: string[]; comparison?: string } } | undefined)?.calculationInfo;
	if (!calc) return null;
	return (
		<Working
			rows={[
				{ label: 'Current through it', value: ampsText(calc.ratedCurrent) },
				{ label: calc.multiplier ? `× ${calc.multiplier}, at least` : 'At least', value: ampsText(calc.calculatedMin) },
				{ label: 'Next rating up', value: rating },
				{ label: 'Protects', value: size },
				{ label: 'Cable carries up to', value: carries }
			]}
			lines={[...(calc.source ? [calc.source] : []), ...(calc.multiplier && calc.multiplierLabel ? [`× ${calc.multiplier}: ${calc.multiplierLabel}`] : []), ...(calc.sourceBreakdown ?? []), ...(calc.comparison ? [calc.comparison] : [])]}
		/>
	);
}

const SET_BY: Record<string, string> = { ampacity: 'ampacity', 'voltage-drop': 'voltage drop', both: 'ampacity and drop', minimum: 'the minimum size' };
const ampsText = (value: number | null | undefined): string => (value != null ? `${round(value)} A` : '');
const percent = (value: number | null | undefined): string => (value != null ? `${round(value)}%` : '');

/** The line-by-line working a professional's tour shows. */
function Working(props: { rows: { label: string; value: string }[]; lines: string[] }) {
	const { rows, lines } = props;
	const [isOpen, setIsOpen] = React.useState(false);
	return (
		<div className="border-border bg-muted mt-2 rounded border px-2.5 py-2">
			<p className="text-muted-foreground text-[11px] font-semibold tracking-wide uppercase">The working</p>
			<dl>
				{rows.map((row) => (
					<Row key={row.label} label={row.label} value={row.value} />
				))}
			</dl>
			{lines.length > 0 ? (
				<>
					<button type="button" aria-expanded={isOpen} className="text-muted-foreground hover:text-foreground mt-1 text-xs" onClick={() => setIsOpen(!isOpen)}>
						Every line of it
					</button>
					{isOpen ? (
						<ul className="text-muted-foreground mt-1 space-y-0.5 text-xs">
							{lines.map((line) => (
								<li key={line}>{line}</li>
							))}
						</ul>
					) : null}
				</>
			) : null}
		</div>
	);
}

function Row(props: { label: string; value: string }) {
	const { label, value } = props;
	if (!value) return null;
	return (
		<div className="flex justify-between gap-3 text-xs">
			<dt className="text-muted-foreground">{label}</dt>
			<dd className="font-medium">{value}</dd>
		</div>
	);
}

function safeSizing(doc: DiagramDoc, wireId: string | null | undefined): CableSizing | null {
	if (!wireId) return null;
	try {
		return sizeWire(doc, wireId);
	} catch {
		return null;
	}
}

const ratingOf = (doc: DiagramDoc, nodeId: string): string => String(doc.nodes.find((node) => node.id === nodeId)?.modelProperties?.find((property) => property.id === 'rated-current')?.value ?? '');

const cableSize = (doc: DiagramDoc, wireId: string | undefined): string | null => {
	const wire = doc.wires.find((candidate) => candidate.id === wireId);
	return wire?.wireSize ? formatWireSize(wire.wireSize, wire.wireSizeUnit ?? 'mm2') : null;
};

function Sign(props: { task: TourTask }) {
	const { task } = props;
	const number = TOUR_ORDER.indexOf(task) + 1;
	const topic = TOUR_TASKS.find((candidate) => candidate.id === task)?.topic;
	return (
		<p className="text-muted-foreground mb-1 text-xs">
			{number} of {TOUR_ORDER.length} · {topic}
		</p>
	);
}

/** The tour: a card beside the canvas, never over it, that can always be folded or turned off. */
export function TourPanel(props: {
	diagramId: string;
	doc: DiagramDoc;
	selection: Selection;
	checksOpen: boolean;
	restartSignal: number;
	onOpenChecks: () => void;
	onCloseChecks: () => void;
	onSave: () => void;
	onSpotlight: (spotlight: TourSpotlight | null) => void;
}) {
	const { diagramId, doc, selection, checksOpen, restartSignal, onOpenChecks, onCloseChecks, onSave, onSpotlight } = props;
	const [record, setRecord] = React.useState<TourRecord | null>(() => {
		const stored = readTourRecord();
		if (stored) return stored;
		return isTourOffered(diagramId) ? newTourRecord(diagramId) : null;
	});
	const [level, setLevel] = React.useState<TourLevel | null>(readTourLevel);
	const [showing, setShowing] = React.useState<TourTask | null>(null);

	const update = React.useCallback((change: (current: TourRecord) => TourRecord) => {
		setRecord((current) => {
			if (!current) return current;
			const next = change(current);
			writeTourRecord(next);
			return next;
		});
	}, []);

	// The first time it's shown, it's remembered as this diagram's tour.
	React.useEffect(() => {
		if (record && !readTourRecord()) {
			writeTourRecord(record);
			clearTourOffer();
		}
	}, [record]);

	const restartedRef = React.useRef(restartSignal);
	React.useEffect(() => {
		if (restartedRef.current === restartSignal) return;
		restartedRef.current = restartSignal;
		const fresh = newTourRecord(diagramId);
		writeTourRecord(fresh);
		writeTourLevel(null);
		setRecord(fresh);
		setLevel(null);
		setShowing(null);
	}, [restartSignal, diagramId]);

	const isHere = !!record && record.diagramId === diagramId;
	const isActive = isHere && !record.dismissed && !record.finishedAt && !record.skipped && level !== null;
	const cable = React.useMemo(() => (isActive ? cableTarget(doc) : null), [isActive, doc]);
	const fuse = React.useMemo(() => (isActive ? batteryFuseTarget(doc) : null), [isActive, doc]);
	const cableRun = React.useMemo(() => (cable ? runWireIds(doc, cable.wireId) : []), [cable, doc]);
	const current = record ? nextTask(record.done) : null;

	// Doing the thing counts, whether or not the card suggested it.
	const selectedWire = selection.wireIds[0] ?? null;
	const selectedNode = selection.nodeIds[0] ?? null;
	React.useEffect(() => {
		if (!isActive) return;
		if (current === 'cable' && selectedWire && cableRun.includes(selectedWire)) update((value) => markDone(value, 'cable'));
		if (current === 'fuse' && selectedNode && fuse?.fuseId === selectedNode) update((value) => markDone(value, 'fuse'));
		// Runs when the selection changes, not when the diagram does.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [selectedWire, selectedNode]);
	React.useEffect(() => {
		if (!isActive || !checksOpen || current !== 'checks') return;
		update((value) => markDone(value, 'checks'));
		setShowing('checks');
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [checksOpen]);

	React.useEffect(() => {
		const onSaved = () => {
			if (isActive) update((value) => markDone(value, 'save'));
		};
		window.addEventListener('wireframe:saved', onSaved);
		return () => window.removeEventListener('wireframe:saved', onSaved);
	}, [isActive, update]);

	React.useEffect(() => {
		if (isActive && showing === 'cable' && cable) {
			const ids = new Set(cableRun.flatMap((id) => {
				const wire = doc.wires.find((candidate) => candidate.id === id);
				return wire ? [wire.sourceNodeId, wire.targetNodeId] : [];
			}));
			onSpotlight({ nodeIds: [...ids], wireIds: cableRun });
		} else if (isActive && showing === 'fuse' && fuse) {
			onSpotlight({ nodeIds: [fuse.fuseId], wireIds: [fuse.wireId] });
		} else {
			onSpotlight(null);
		}
		// The diagram changes often; only a new stop moves the spotlight.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [isActive, showing, cable?.wireId, fuse?.fuseId]);

	React.useEffect(() => () => onSpotlight(null), [onSpotlight]);

	if (!record || !isHere || record.dismissed) return null;

	const close = () => {
		setShowing(null);
		update((value) => ({ ...value, dismissed: true }));
	};
	const skip = () => {
		setShowing(null);
		update((value) => ({ ...value, skipped: true }));
	};
	const show = (task: TourTask | null) => {
		if (task === 'checks' && checksOpen) update((value) => markDone(value, 'checks'));
		setShowing(task);
	};
	const carryOn = () => {
		update((value) => ({ ...value, started: true, skipped: false }));
		show(nextTask(record.done));
	};
	const chooseLevel = (chosen: TourLevel) => {
		writeTourLevel(chosen);
		setLevel(chosen);
		update((value) => ({ ...value, started: true, skipped: false }));
		show(nextTask(record.done));
	};
	const next = () => {
		if (!showing) return;
		if (showing === 'checks') onCloseChecks();
		update((value) => markDone(value, showing));
		const after = TOUR_ORDER.slice(TOUR_ORDER.indexOf(showing) + 1).find((task) => !record.done.includes(task));
		show(after ?? nextTask([...record.done, showing]));
	};
	const back = () => {
		if (!showing) return;
		const index = TOUR_ORDER.indexOf(showing);
		if (showing === 'checks') onCloseChecks();
		show(index > 0 ? (TOUR_ORDER[index - 1] as TourTask) : showing);
	};

	const cardClass = 'border-border bg-card pointer-events-auto absolute right-3 bottom-16 z-20 w-80 max-w-[calc(100%-1.5rem)] rounded-md border p-3 text-sm shadow-lg';

	if (record.finishedAt) {
		return (
			<aside aria-label="Get to know your system" className={cardClass}>
				<p className="mb-2">Tour done. Every cable, fuse and finding opens the way you've just seen.</p>
				<Button className="h-7 px-2 text-xs" onClick={close}>
					Done
				</Button>
			</aside>
		);
	}

	if (record.skipped) {
		return (
			<aside aria-label="Get to know your system" className="border-border bg-card pointer-events-auto absolute right-3 bottom-16 z-20 flex max-w-[calc(100%-1.5rem)] items-center gap-2 rounded-md border px-2 py-1 text-xs shadow">
				<span>{record.started ? `Get to know your system · ${record.done.length}/${TOUR_ORDER.length} done` : `A quick tour of your system · ${TOUR_ORDER.length} stops`}</span>
				<Button variant="ghost" className="h-6 px-2 text-xs" onClick={carryOn}>
					{record.started ? 'Carry on' : 'Show me around'}
				</Button>
				<Button variant="ghost" className="h-6 px-1 text-xs" aria-label="Turn the tour off" onClick={close}>
					✕
				</Button>
			</aside>
		);
	}

	if (level === null) {
		return (
			<aside role="dialog" aria-label="Take a quick tour of your system" className={cardClass}>
				<h2 className="font-medium">Take a quick tour of your system</h2>
				<p className="text-muted-foreground mb-2 text-xs">Which is closer to you? It sets how much each stop explains.</p>
				<div role="group" aria-label="Which is closer to you?" className="grid gap-1.5">
					{LEVELS.map((option) => (
						<button key={option.id} type="button" onClick={() => chooseLevel(option.id)} className="border-border hover:bg-muted rounded-md border p-2 text-left">
							<span className="block text-xs font-medium">{option.title}</span>
							<span className="text-muted-foreground block text-xs">{option.detail}</span>
						</button>
					))}
					<button type="button" onClick={close} className="border-border hover:bg-muted rounded-md border p-2 text-left">
						<span className="block text-xs font-medium">No tour, thanks</span>
						<span className="text-muted-foreground block text-xs">I'll find my way around</span>
					</button>
				</div>
			</aside>
		);
	}

	const isDiy = level === 'diy';
	const footer = (nextLabel: string, onNext: () => void) => (
		<div className="mt-3 flex items-center justify-between gap-2">
			<Button variant="ghost" className="h-7 px-2 text-xs" onClick={skip}>
				Skip the rest
			</Button>
			<div className="flex gap-1">
				{showing !== 'cable' ? (
					<Button variant="ghost" className="h-7 px-2 text-xs" onClick={back}>
						Back
					</Button>
				) : null}
				<Button variant="primary" className="h-7 px-2 text-xs" onClick={onNext}>
					{nextLabel}
				</Button>
			</div>
		</div>
	);

	if (showing === 'cable') {
		const sizing = safeSizing(doc, cable?.wireId);
		const size = cableSize(doc, cable?.wireId);
		const run = cable ? runMetres(doc, cable.wireId) : null;
		const minimum = sizing as { minimumSizeLabel?: string; minimumSizeDisplay?: string } | null | undefined;
		const amps = round(sizing?.currentAmps);
		const lead = !cable ? 'This diagram has no cable to show yet.' : cable.feeds === 'inverter' ? `The inverter draws up to ${amps} A at full load.` : `The battery can deliver up to ${amps} A through it.`;
		return (
			<aside aria-label={`Get to know your system, step 1 of ${TOUR_ORDER.length}`} className={cardClass}>
				<Sign task="cable" />
				<h2 className="font-medium">{size ? `Why this cable is ${size}` : 'Why this cable is the size it is'}</h2>
				<p className="text-muted-foreground mt-1 text-xs">{lead}</p>
				<p className="text-muted-foreground mt-1 text-xs">{isDiy ? (cable?.feeds === 'inverter' ? 'Thinner, and it would lose enough voltage to cut the inverter out.' : 'Thinner, and it would lose too much voltage on the way.') : 'Sized for it within the drop allowed.'}</p>
				<dl className="mt-2 space-y-0.5">
					<Row label="Most it carries" value={amps ? `${amps} A` : ''} />
					<Row label="Voltage lost" value={sizing?.voltageDropPercent != null ? `${round(sizing.voltageDropPercent)}%` : ''} />
				</dl>
				{!isDiy && sizing ? (
					<Working
						rows={[
							{ label: 'Design current', value: ampsText(sizing.currentAmps) },
							{ label: 'Run, there and back', value: run ? `2 × ${run} m` : '' },
							{ label: 'For ampacity', value: sizing.ampacitySizeDisplay ?? '' },
							{ label: 'For voltage drop', value: sizing.voltageDropSizeDisplay ?? '' },
							{ label: minimum?.minimumSizeLabel ? `Minimum (${minimum.minimumSizeLabel})` : 'Minimum', value: minimum?.minimumSizeDisplay ?? '' },
							{ label: 'Set by', value: SET_BY[sizing.sizingMethod ?? ''] ?? sizing.sizingMethod ?? '' },
							{ label: size ? `${size} carries` : 'Carries', value: ampsText(sizing.ampacity) },
							{ label: size ? `Drop on ${size}` : 'Voltage drop', value: percent(sizing.voltageDropPercent) },
							{ label: 'Protected by', value: ampsText((sizing as { rawFuseRating?: number | null }).rawFuseRating) }
						]}
						lines={sizing.assumptions.map((assumption) => assumption.text)}
					/>
				) : null}
				{cable ? <p className="text-muted-foreground mt-2 text-xs">It's lit on the canvas. Click any cable to see its own figures.</p> : null}
				{footer('Next: its fuse', next)}
			</aside>
		);
	}

	if (showing === 'fuse') {
		const rating = fuse ? ratingOf(doc, fuse.fuseId) : '';
		const size = cableSize(doc, fuse?.wireId);
		const sizing = safeSizing(doc, fuse?.wireId);
		return (
			<aside aria-label={`Get to know your system, step 2 of ${TOUR_ORDER.length}`} className={cardClass}>
				<Sign task="fuse" />
				<h2 className="font-medium">{rating ? `This ${rating} fuse protects the battery cable` : 'This fuse protects the battery cable'}</h2>
				<p className="text-muted-foreground mt-1 text-xs">
					{!fuse
						? 'This diagram has no fuse beside its battery yet. Add one before anything else.'
						: isDiy
							? `If the ${size ?? ''} cable from the battery shorts, this blows before the cable gets hot enough to start a fire.`
							: `At the battery's positive, it opens if the ${size ?? ''} cable from it shorts. Each circuit after it has its own fuse.`}
				</p>
				<dl className="mt-2 space-y-0.5">
					<Row label="Protects" value={size ?? ''} />
					<Row label="Cable carries up to" value={sizing?.ampacity != null ? `${round(sizing.ampacity)} A` : ''} />
					<Row label="Fuse rating" value={rating} />
				</dl>
				{!isDiy && fuse ? <FuseWorking doc={doc} fuseId={fuse.fuseId} rating={rating} size={size ?? ''} carries={ampsText(sizing?.ampacity)} /> : null}
				{footer('Next: System Checks', next)}
			</aside>
		);
	}

	if (showing === 'checks') {
		const issues = validateDiagram(doc);
		const safety = issues.filter((issue) => issue.severity === 'safety').length;
		return (
			<aside aria-label={`Get to know your system, step 3 of ${TOUR_ORDER.length}`} className={cardClass}>
				<Sign task="checks" />
				<h2 className="font-medium">{checksOpen ? 'What was checked, and how to read it' : 'Open System Checks'}</h2>
				{checksOpen ? (
					<>
						<p className="text-muted-foreground mt-1 text-xs">{isDiy ? 'They looked for what starts fires, like a cable with no fuse. They run again after every change. Each finding has a level:' : 'They run again after every change. Each finding has a level:'}</p>
						<dl className="mt-2 space-y-1 text-xs">
							<div>
								<dt className="inline font-medium">Safety: </dt>
								<dd className="text-muted-foreground inline">{safety === 0 ? 'Fix before you build. You have none.' : `Fix before you build. You have ${safety}.`}</dd>
							</div>
							<div>
								<dt className="inline font-medium">Review: </dt>
								<dd className="text-muted-foreground inline">Worth a look; it may be fine as it is.</dd>
							</div>
							<div>
								<dt className="inline font-medium">Info: </dt>
								<dd className="text-muted-foreground inline">A suggestion.</dd>
							</div>
						</dl>
						{footer('Next: save it', next)}
					</>
				) : (
					<>
						<p className="text-muted-foreground mt-1 text-xs">Click the issues count in the toolbar, or open them from here.</p>
						<div className="mt-2">
							<Button onClick={onOpenChecks} className="h-7 px-2 text-xs">
								Open System Checks
							</Button>
						</div>
						{footer('Skip this one', next)}
					</>
				)}
			</aside>
		);
	}

	if (showing === 'save') {
		return (
			<aside aria-label={`Get to know your system, step 4 of ${TOUR_ORDER.length}`} className={cardClass}>
				<Sign task="save" />
				<h2 className="font-medium">Save your diagram</h2>
				<p className="text-muted-foreground mt-1 text-xs">Your diagram saves itself in this browser as you go, and only here. Save now, then export a file or name a version to keep a copy.</p>
				{footer('Save diagram', () => {
					onSave();
					update((value) => markDone(value, 'save'));
					setShowing(null);
				})}
			</aside>
		);
	}

	return (
		<aside aria-label="Get to know your system" className={cardClass}>
			<div className="flex items-start justify-between gap-2">
				<h2 className="font-medium">Get to know your system</h2>
				<Button variant="ghost" className="h-6 px-1 text-xs" aria-label="Turn the tour off" onClick={close}>
					✕
				</Button>
			</div>
			<p className="text-muted-foreground text-xs">{isDiy ? 'Four things to try on the diagram you just built. Each one shows you where to look, and what the words mean.' : 'Four things to try on the diagram you just built. Each one shows you where to look.'}</p>
			<ol className="mt-2 space-y-1 text-xs">
				{TOUR_TASKS.map((task) => {
					const isDone = record.done.includes(task.id);
					return (
						<li key={task.id}>
							<button type="button" onClick={() => show(task.id)} className={cn('hover:bg-muted flex w-full items-center gap-2 rounded px-1 py-0.5 text-left', isDone && 'text-muted-foreground')}>
								<span aria-hidden>{isDone ? '✓' : '○'}</span>
								<span>
									{task.title}
									{isDone ? <span className="sr-only"> (done)</span> : null}
								</span>
							</button>
						</li>
					);
				})}
			</ol>
			<div className="mt-3 flex items-center justify-between gap-2">
				<Button variant="ghost" className="h-7 px-2 text-xs" onClick={skip}>
					Skip for now
				</Button>
				<Button variant="primary" className="h-7 px-2 text-xs" onClick={() => show(current)}>
					{record.started ? 'Next task' : 'Show me'}
				</Button>
			</div>
		</aside>
	);
}
