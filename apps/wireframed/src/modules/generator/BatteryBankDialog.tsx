import React from 'react';
import { Button } from '@/components/ui';
import type { PaletteEntry } from '@/modules/catalog';
import { snapToGrid, type DiagramDoc, type DiagramNode, type Point } from '@/modules/diagram';
import { describeNode } from '@/modules/engine';
import { BANK_MAX, BANK_MIN, buildBank, findBank, insertGroup, isBuildError, type BuilderOrientation, type BuiltBank, type ExistingGroup, type ParallelMode } from './builders';
import { ModelSelect, PartPicker, recentPart, rememberPart, Segmented, SectionLabel, Stat, Stepper, StringsPreview, useBuilderCatalog } from './BuilderParts';
import { configDimensions, factorPairs } from '@/modules/calculators/logic/series-parallel';

const RECENT_KEY = 'wireframe.bank-builder.recent';
const DEFAULT_PART = 'lithium-battery';
const DEFAULT_COUNT = 4;

const CHEMISTRIES = ['Lithium', 'AGM', 'Gel'];

function chemistryOf(part: PaletteEntry): string {
	const chemistry = String(part.data['chemistry'] ?? '').toLowerCase();
	if (chemistry.includes('lifepo') || chemistry.includes('lithium') || chemistry.includes('li-')) return 'Lithium';
	if (chemistry.includes('agm')) return 'AGM';
	if (chemistry.includes('gel')) return 'Gel';
	return 'Other';
}

const numberOr = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** What a bank adds up to. A battery without figures reads as 12 V with its capacity unknown. */
export function bankSummary(batteries: DiagramNode[], series: number) {
	const [first] = batteries;
	if (!first) return null;
	const parallel = Math.max(1, Math.round(batteries.length / series));
	const description = describeNode(first);
	const perVoltage = numberOr(description['batteryVoltage']) ?? 12;
	const perAh = numberOr(description['batteryAh']);
	const voltage = perVoltage * series;
	const totalAh = perAh === null ? null : perAh * parallel;
	return { perVoltage, perAh, parallel, voltage, totalAh, kWh: totalAh === null ? null : (voltage * totalAh) / 1000 };
}

const trimNumber = (value: number): string => String(Math.round(value * 100) / 100);

export function BatteryBankDialog(props: {
	doc: DiagramDoc;
	palette: PaletteEntry[];
	seedNodeId?: string | undefined;
	viewCenter: () => Point;
	onDone: (doc: DiagramDoc, insertedNodeIds: string[], message: string) => void;
	onClose: () => void;
}) {
	const { doc, palette, seedNodeId, viewCenter, onDone, onClose } = props;
	const dialogRef = React.useRef<HTMLDialogElement>(null);
	const seed = seedNodeId ? doc.nodes.find((node) => node.id === seedNodeId) : undefined;
	const existing = React.useMemo<ExistingGroup | null>(() => (seed ? findBank(doc, seed.id) : null), [doc, seed]);
	const batteries = React.useMemo(() => palette.filter((part) => part.type === 'battery'), [palette]);
	const [partId, setPartId] = React.useState(() => seed?.componentId ?? recentPart(RECENT_KEY) ?? DEFAULT_PART);
	const part = batteries.find((candidate) => candidate.id === partId) ?? batteries.find((candidate) => candidate.id === DEFAULT_PART);
	const [modelId, setModelId] = React.useState<string | undefined>(() => seed?.modelId);
	const [count, setCount] = React.useState(() => (existing && existing.count >= BANK_MIN && existing.count <= BANK_MAX ? existing.count : DEFAULT_COUNT));
	const [seriesChoice, setSeriesChoice] = React.useState(1);
	const [parallelMode, setParallelMode] = React.useState<ParallelMode>('busbar');
	const [orientation, setOrientation] = React.useState<BuilderOrientation>('vertical');
	const { catalog, library } = useBuilderCatalog(palette, part);

	React.useEffect(() => {
		dialogRef.current?.showModal();
	}, []);

	const configs = React.useMemo(() => factorPairs(count), [count]);
	const config = configs.find((candidate) => candidate.series === seriesChoice) ?? configs[0] ?? { series: 1, parallel: count, label: '' };
	const upright = configDimensions(config);
	const { rows, cols } = orientation === 'horizontal' ? { rows: upright.cols, cols: upright.rows } : upright;
	const chosenModel = modelId ?? part?.modelId;

	const built = React.useMemo(() => {
		if (!part) return { error: 'There are no batteries in the catalogue.' };
		return buildBank({ entry: part, modelId: chosenModel, count, series: config.series, rows, cols, parallelMode, orientation, anchor: { x: 0, y: 0 } }, catalog);
	}, [catalog, chosenModel, cols, config.series, count, orientation, parallelMode, part, rows]);
	const error = isBuildError(built) ? built.error : null;
	const summary = isBuildError(built) ? null : bankSummary((built as BuiltBank).nodes.filter((node) => (built as BuiltBank).batteryNodeIds.includes(node.id)), config.series);

	const insert = () => {
		if (!part) return;
		const center = viewCenter();
		const placed = buildBank(
			{
				entry: part,
				modelId: chosenModel,
				count,
				series: config.series,
				rows,
				cols,
				parallelMode,
				orientation,
				anchor: existing ? existing.anchor : seed ? { x: seed.x, y: snapToGrid(seed.y + seed.height + 120) } : center,
				anchorMode: existing || seed ? 'top-left' : 'center'
			},
			catalog
		);
		if (isBuildError(placed)) return;
		rememberPart(RECENT_KEY, part.id);
		const result = insertGroup(doc, placed, existing, 'storage', seed?.id);
		const units = placed.batteryNodeIds.length;
		const message = existing
			? result.reconnected > 0
				? `Bank replaced with ${units} batteries, ${result.reconnected} ${result.reconnected === 1 ? 'connection' : 'connections'} reconnected`
				: `Bank replaced with ${units} batteries`
			: placed.hasBusbars
				? `Added ${units} batteries and busbars`
				: `Added ${units} batteries`;
		onDone(result.doc, result.insertedNodeIds, message);
		dialogRef.current?.close();
	};

	const parallelHint = config.parallel === 1 ? 'One string — nothing to run in parallel.' : parallelMode === 'busbar' ? (config.series > 1 ? 'Adds a positive and negative busbar with one leg per string.' : 'Adds a positive and negative busbar with one leg per battery.') : 'Links each battery to the next, tapping opposite corners.';

	return (
		<dialog ref={dialogRef} aria-labelledby="bank-title" onClose={onClose} className="bg-card text-foreground m-auto max-h-[92dvh] w-full max-w-3xl overflow-y-auto rounded-lg p-6 shadow-xl backdrop:bg-black/40">
			<h2 id="bank-title" className="font-display mb-4 text-xl font-semibold">
				Build a battery bank
			</h2>
			<div className="grid gap-5 md:grid-cols-2">
				<div className="space-y-4">
					<div className="bg-muted/30 border-border relative rounded-md border p-3">
						<StringsPreview count={count} rows={rows} cols={cols} series={config.series} joined={config.parallel > 1 ? (parallelMode === 'busbar' ? 'busbar' : 'links') : 'none'} orientation={orientation} />
						<Button
							className="absolute right-2 bottom-2 h-7 px-2 text-xs"
							title={orientation === 'vertical' ? 'Lay the bank out horizontally' : 'Stand the bank up vertically'}
							onClick={() => setOrientation((current) => (current === 'vertical' ? 'horizontal' : 'vertical'))}
						>
							Rotate
						</Button>
					</div>
					{summary ? (
						<div className="space-y-2">
							<p className="text-muted-foreground text-center font-mono text-xs">
								{count} × {trimNumber(summary.perVoltage)} V {summary.perAh === null ? '' : `${trimNumber(summary.perAh)} Ah `}· {config.series}S{config.parallel}P
							</p>
							<div className="grid grid-cols-3 gap-2">
								<Stat value={`${trimNumber(summary.voltage)} V`} label={config.series > 1 ? `${config.series} in series` : 'Nominal'} />
								<Stat value={summary.totalAh === null ? '—' : `${trimNumber(summary.totalAh)} Ah`} label={config.parallel > 1 ? `${config.parallel} in parallel` : 'Capacity'} />
								<Stat value={summary.kWh === null ? '—' : summary.kWh.toFixed(2)} label="kWh" />
							</div>
						</div>
					) : null}
					<div>
						<SectionLabel>How many batteries</SectionLabel>
						<Stepper value={count} min={BANK_MIN} max={BANK_MAX} lessLabel="One fewer battery" moreLabel="One more battery" onChange={setCount} />
					</div>
					<div>
						<SectionLabel>Configuration</SectionLabel>
						<Segmented
							label="Series and parallel configuration"
							items={configs.map((candidate) => ({ value: String(candidate.series), label: candidate.label }))}
							value={String(config.series)}
							onChange={(value) => setSeriesChoice(Number(value))}
						/>
					</div>
					<div>
						<SectionLabel dim={config.parallel <= 1}>Parallel wiring</SectionLabel>
						<Segmented<ParallelMode>
							label="Parallel wiring"
							items={[
								{ value: 'busbar', label: 'Busbars', disabled: config.parallel === 1 },
								{ value: 'daisy-chain', label: 'Daisy-chain', disabled: config.parallel === 1 }
							]}
							value={config.parallel > 1 ? parallelMode : ''}
							onChange={setParallelMode}
						/>
						<p className="text-muted-foreground mt-1 text-xs">{parallelHint}</p>
					</div>
				</div>
				<div className="space-y-3">
					<SectionLabel>Battery</SectionLabel>
					<PartPicker
						label="Batteries"
						searchLabel="Search batteries…"
						emptyLabel="No batteries match."
						filterLabel="Battery chemistry"
						filterValues={CHEMISTRIES}
						filterOf={chemistryOf}
						parts={batteries}
						selectedId={part?.id ?? ''}
						onSelect={(next) => {
							setPartId(next.id);
							setModelId(next.modelId);
						}}
					/>
					<ModelSelect library={library} modelId={chosenModel} hint="Change the model to pick a different capacity or voltage." typical="Typical figures — no model data" onChange={setModelId} />
				</div>
			</div>
			<div className="mt-5 flex items-center justify-end gap-2">
				{error ? (
					<p role="alert" className="text-destructive mr-auto text-sm">
						{error}
					</p>
				) : null}
				<Button onClick={() => dialogRef.current?.close()}>Cancel</Button>
				<Button variant="primary" disabled={!!error} onClick={insert}>
					{existing ? `Replace bank with ${count}` : `Add ${count} batteries`}
				</Button>
			</div>
		</dialog>
	);
}
